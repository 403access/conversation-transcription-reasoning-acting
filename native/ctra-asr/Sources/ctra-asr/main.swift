import AVFoundation
import CoreMedia
import Foundation
import Speech

@main
struct CTRAASR {
    static func main() async throws {
        var file: String?
        var localeID = "en-US"
        var stdio = false
        var stream = false
        var arguments = Array(CommandLine.arguments.dropFirst())
        while let argument = arguments.first {
            arguments.removeFirst()
            switch argument {
            case "--file":
                file = arguments.first
                if !arguments.isEmpty { arguments.removeFirst() }
            case "--locale":
                localeID = arguments.first ?? localeID
                if !arguments.isEmpty { arguments.removeFirst() }
            case "--stdio":
                stdio = true
            case "--stream":
                stream = true
            default:
                FileHandle.standardError.write(Data("unknown argument: \(argument)\n".utf8))
                exit(2)
            }
        }
        if stream {
            try await runStream(localeID: localeID)
            return
        }
        if stdio {
            try await runStdio(localeID: localeID)
            return
        }
        guard let file else {
            FileHandle.standardError.write(
                Data("usage: ctra-asr --file <wav> [--locale en-US] | --stdio\n".utf8)
            )
            exit(2)
        }
        try await transcribe(URL(fileURLWithPath: file), localeID: localeID)
    }

    static func transcribe(_ url: URL, localeID: String) async throws {
        let requested = Locale(identifier: localeID)
        guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: requested) else {
            throw NSError(domain: "ctra-asr", code: 3, userInfo: [
                NSLocalizedDescriptionKey: "locale not supported: \(localeID)"
            ])
        }
        let transcriber = SpeechTranscriber(
            locale: locale,
            transcriptionOptions: [],
            reportingOptions: [.volatileResults],
            attributeOptions: [.audioTimeRange]
        )
        if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
            try await request.downloadAndInstall()
        }
        guard let analyzerFormat = await SpeechAnalyzer.bestAvailableAudioFormat(
            compatibleWith: [transcriber]
        ) else {
            throw NSError(domain: "ctra-asr", code: 4, userInfo: [
                NSLocalizedDescriptionKey: "no compatible audio format"
            ])
        }

        let analyzer = SpeechAnalyzer(modules: [transcriber])
        let (input, builder) = AsyncStream.makeStream(of: AnalyzerInput.self)
        let results = Task {
            var finalText: [String] = []
            for try await result in transcriber.results {
                let text = String(result.text.characters)
                if result.isFinal {
                    finalText.append(text)
                    let payload: [String: Any] = [
                        "type": "final",
                        "text": text,
                        "language": locale.identifier,
                    ]
                    try emit(payload)
                } else {
                    let payload: [String: Any] = [
                        "type": "partial",
                        "text": text,
                        "language": locale.identifier,
                    ]
                    try emit(payload)
                }
            }
            return finalText
        }

        let file = try AVAudioFile(forReading: url)
        let converter = AnalyzerInputConverter(analyzerFormat: analyzerFormat)
        let chunkSize: AVAudioFrameCount = 4_096
        guard let buffer = AVAudioPCMBuffer(
            pcmFormat: file.processingFormat,
            frameCapacity: chunkSize
        ) else {
            throw NSError(domain: "ctra-asr", code: 5)
        }
        while file.framePosition < file.length {
            try file.read(into: buffer, frameCount: chunkSize)
            if buffer.frameLength == 0 { break }
            for inputBuffer in try converter.convert(buffer, at: nil) {
                builder.yield(inputBuffer)
            }
        }
        for inputBuffer in try converter.flush() {
            builder.yield(inputBuffer)
        }
        builder.finish()
        try await analyzer.start(inputSequence: input)
        try await analyzer.finalizeAndFinishThroughEndOfInput()
        _ = try await results.value
    }



    static func runStream(localeID: String) async throws {
        var analyzer: SpeechAnalyzer?
        var continuation: AsyncStream<AnalyzerInput>.Continuation?
        var converter: AnalyzerInputConverter?
        var results: Task<Void, Error>?

        func finish() async throws {
            continuation?.finish()
            if let analyzer {
                try await analyzer.finalizeAndFinishThroughEndOfInput()
            }
            if let results {
                try await results.value
            }
            try emit(["type": "stream_end"])
            analyzer = nil
            continuation = nil
            converter = nil
            results = nil
        }

        func start(localeID: String) async throws {
            if analyzer != nil {
                try await finish()
            }
            let requested = Locale(identifier: localeID)
            guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: requested) else {
                throw NSError(domain: "ctra-asr", code: 3, userInfo: [
                    NSLocalizedDescriptionKey: "locale not supported: \(localeID)"
                ])
            }
            let transcriber = SpeechTranscriber(
                locale: locale,
                transcriptionOptions: [],
                reportingOptions: [.volatileResults],
                attributeOptions: [.audioTimeRange]
            )
            if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
                try await request.downloadAndInstall()
            }
            guard let analyzerFormat = await SpeechAnalyzer.bestAvailableAudioFormat(
                compatibleWith: [transcriber]
            ) else {
                throw NSError(domain: "ctra-asr", code: 4)
            }
            let newAnalyzer = SpeechAnalyzer(modules: [transcriber])
            let (input, newContinuation) = AsyncStream.makeStream(of: AnalyzerInput.self)
            results = Task {
                for try await result in transcriber.results {
                    let text = String(result.text.characters)
                    let startMs = Int(CMTimeGetSeconds(result.range.start) * 1000)
                    let endMs = Int(CMTimeGetSeconds(result.range.end) * 1000)
                    let finalized = CMTimeGetSeconds(result.resultsFinalizationTime) * 1000
                    try emit([
                        "type": result.isFinal ? "final" : "partial",
                        "text": text,
                        "language": locale.identifier,
                        "start_ms": startMs,
                        "end_ms": endMs,
                        "latency_ms": max(0, Int(finalized) - endMs),
                    ])
                }
            }
            analyzer = newAnalyzer
            continuation = newContinuation
            converter = AnalyzerInputConverter(analyzerFormat: analyzerFormat)
            try await newAnalyzer.start(inputSequence: input)
            try emit(["type": "ready", "language": locale.identifier])
        }

        func feed(_ data: Data) throws {
            guard data.count % 2 == 0, let converter else { return }
            let samples = data.withUnsafeBytes { raw -> [Int16] in
                Array(raw.bindMemory(to: Int16.self))
            }
            guard let inputFormat = AVAudioFormat(
                commonFormat: .pcmFormatFloat32,
                sampleRate: 16_000,
                channels: 1,
                interleaved: false
            ), let buffer = AVAudioPCMBuffer(
                pcmFormat: inputFormat,
                frameCapacity: AVAudioFrameCount(samples.count)
            ), let channel = buffer.floatChannelData?[0] else {
                throw NSError(domain: "ctra-asr", code: 6)
            }
            buffer.frameLength = AVAudioFrameCount(samples.count)
            for index in samples.indices {
                channel[index] = Float(samples[index]) / 32_768.0
            }
            for inputBuffer in try converter.convert(buffer, at: nil) {
                continuation?.yield(inputBuffer)
            }
        }

        while let line = readLine(strippingNewline: true) {
            if line.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                continue
            }
            guard
                let data = line.data(using: .utf8),
                let object = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                let type = object["type"] as? String
            else {
                FileHandle.standardError.write(Data("invalid stream request\n".utf8))
                continue
            }
            switch type {
            case "start":
                try await start(localeID: (object["locale"] as? String) ?? localeID)
            case "pcm":
                if let encoded = object["pcm"] as? String,
                   let pcm = Data(base64Encoded: encoded) {
                    try feed(pcm)
                }
            case "end":
                try await finish()
            default:
                FileHandle.standardError.write(Data("unknown stream message: \(type)\n".utf8))
            }
        }
        if analyzer != nil {
            try await finish()
        }
    }

    static func runStdio(localeID: String) async throws {
        while let line = readLine(strippingNewline: true) {
            if line.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                continue
            }
            guard
                let data = line.data(using: .utf8),
                let object = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                let encoded = object["pcm"] as? String,
                let pcm = Data(base64Encoded: encoded),
                pcm.count % 2 == 0
            else {
                FileHandle.standardError.write(Data("invalid request\n".utf8))
                continue
            }
            let locale = (object["locale"] as? String) ?? localeID
            let samples = pcm.withUnsafeBytes { raw -> [Int16] in
                let buffer = raw.bindMemory(to: Int16.self)
                return Array(buffer)
            }
            let text = try await transcribeSamples(samples, localeID: locale)
            try emit([
                "type": "final",
                "text": text,
                "language": locale,
            ])
        }
    }

    static func transcribeSamples(_ samples: [Int16], localeID: String) async throws -> String {
        let requested = Locale(identifier: localeID)
        guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: requested) else {
            throw NSError(domain: "ctra-asr", code: 3, userInfo: [
                NSLocalizedDescriptionKey: "locale not supported: \(localeID)"
            ])
        }
        let transcriber = SpeechTranscriber(
            locale: locale,
            transcriptionOptions: [],
            reportingOptions: [.volatileResults],
            attributeOptions: [.audioTimeRange]
        )
        if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
            try await request.downloadAndInstall()
        }
        guard let analyzerFormat = await SpeechAnalyzer.bestAvailableAudioFormat(
            compatibleWith: [transcriber]
        ) else {
            throw NSError(domain: "ctra-asr", code: 4, userInfo: [
                NSLocalizedDescriptionKey: "no compatible audio format"
            ])
        }
        guard let inputFormat = AVAudioFormat(
            commonFormat: .pcmFormatFloat32,
            sampleRate: 16_000,
            channels: 1,
            interleaved: false
        ), let buffer = AVAudioPCMBuffer(
            pcmFormat: inputFormat,
            frameCapacity: AVAudioFrameCount(samples.count)
        ), let channel = buffer.floatChannelData?[0] else {
            throw NSError(domain: "ctra-asr", code: 6)
        }
        buffer.frameLength = AVAudioFrameCount(samples.count)
        for index in samples.indices {
            channel[index] = Float(samples[index]) / 32_768.0
        }

        let analyzer = SpeechAnalyzer(modules: [transcriber])
        let (input, builder) = AsyncStream.makeStream(of: AnalyzerInput.self)
        let results = Task {
            var finalText = ""
            for try await result in transcriber.results {
                let text = String(result.text.characters)
                if result.isFinal {
                    finalText += text
                } else {
                    try emit([
                        "type": "partial",
                        "text": text,
                        "language": locale.identifier,
                    ])
                }
            }
            return finalText
        }
        let converter = AnalyzerInputConverter(analyzerFormat: analyzerFormat)
        for inputBuffer in try converter.convert(buffer, at: nil) {
            builder.yield(inputBuffer)
        }
        for inputBuffer in try converter.flush() {
            builder.yield(inputBuffer)
        }
        builder.finish()
        try await analyzer.start(inputSequence: input)
        try await analyzer.finalizeAndFinishThroughEndOfInput()
        return try await results.value
    }

    static func emit(_ payload: [String: Any]) throws {
        let data = try JSONSerialization.data(withJSONObject: payload, options: [])
        FileHandle.standardOutput.write(data)
        FileHandle.standardOutput.write(Data("\n".utf8))
    }
}
