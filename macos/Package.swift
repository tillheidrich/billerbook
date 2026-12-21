// swift-tools-version:5.10
// Billerbook for macOS: a native AppKit shell. The editor runs in a WKWebView, the layout and
// print engine (server.mjs, also the MCP server) runs as a Node helper inside the app bundle.
import PackageDescription

let package = Package(
    name: "Billerbook",
    platforms: [.macOS(.v13)],
    targets: [
        .executableTarget(
            name: "Billerbook",
            path: "Sources/Billerbook",
            linkerSettings: [.linkedFramework("AppKit"), .linkedFramework("WebKit"), .linkedFramework("Security")]
        )
    ]
)
