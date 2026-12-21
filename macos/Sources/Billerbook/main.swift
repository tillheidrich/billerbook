import AppKit
import Foundation

// Older MCP client configurations start the app binary with ELECTRON_RUN_AS_NODE=1 and
// mcp.mjs as argument (that is how the Electron app doubled as Node). Keep that working:
// hand the whole call over to the bundled Node, so stdin and stdout stay with the MCP client.
if ProcessInfo.processInfo.environment["ELECTRON_RUN_AS_NODE"] == "1" {
    let node = Paths.node.path
    unsetenv("ELECTRON_RUN_AS_NODE")
    let args = [node, "--disable-warning=ExperimentalWarning"] + CommandLine.arguments.dropFirst()
    let cargs = args.map { strdup($0) } + [nil]
    execv(node, cargs)
    perror("billerbook-node")
    exit(127)
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    let delegate = AppDelegate()
    app.delegate = delegate
    app.setActivationPolicy(.regular)
    withExtendedLifetime(delegate) { app.run() }
}
