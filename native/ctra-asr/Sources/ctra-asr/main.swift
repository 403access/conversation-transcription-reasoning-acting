import AVFoundation
import Foundation
import Speech

@main
struct CTRAASR {
    static func main() async throws {
        var file: String?
        var localeID = "en-US"
        var stdio = false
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
            default:
                FileHandle.standardError.write(Data("unknown argument: \(argument)\n".utf8))
                exit(2)
            }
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
