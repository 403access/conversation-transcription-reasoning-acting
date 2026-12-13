// swift-tools-version: 6.4
import PackageDescription

let package = Package(
    name: "ctra-asr",
    platforms: [.macOS(.v27)],
    products: [
        .executable(name: "ctra-asr", targets: ["ctra-asr"]),
    ],
    targets: [
        .executableTarget(name: "ctra-asr", path: "Sources/ctra-asr"),
    ]
)
