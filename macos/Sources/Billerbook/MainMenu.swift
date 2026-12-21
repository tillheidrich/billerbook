import AppKit

enum MainMenu {
    private static func item(_ title: String, _ action: Selector?, _ key: String = "", _ mods: NSEvent.ModifierFlags = .command, target: AnyObject? = nil) -> NSMenuItem {
        let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
        i.keyEquivalentModifierMask = mods
        i.target = target
        return i
    }

    private static func menu(_ title: String, _ items: [NSMenuItem]) -> NSMenuItem {
        let top = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        let m = NSMenu(title: title)
        items.forEach { m.addItem($0) }
        top.submenu = m
        return top
    }

    static func build(target d: AppDelegate) -> NSMenu {
        let main = NSMenu()

        let services = NSMenuItem(title: "Services", action: nil, keyEquivalent: "")
        services.submenu = NSMenu(title: "Services")
        NSApp.servicesMenu = services.submenu
        main.addItem(menu("Billerbook", [
            item("About Billerbook", #selector(AppDelegate.showAbout(_:)), target: d),
            item("Check for Updates…", #selector(AppDelegate.checkForUpdates(_:)), target: d),
            .separator(),
            services,
            .separator(),
            item("Hide Billerbook", #selector(NSApplication.hide(_:)), "h"),
            item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
            item("Show All", #selector(NSApplication.unhideAllApplications(_:))),
            .separator(),
            item("Quit Billerbook", #selector(NSApplication.terminate(_:)), "q"),
        ]))

        main.addItem(menu("File", [
            item("Show Data Folder", #selector(AppDelegate.showDataFolder(_:)), target: d),
            item("Show Exports", #selector(AppDelegate.showExports(_:)), "e", [.command, .shift], target: d),
            .separator(),
            item("Install Lightroom Classic Plug-in…", #selector(AppDelegate.installLightroomPlugin(_:)), target: d),
            .separator(),
            item("Close Window", #selector(NSWindow.performClose(_:)), "w"),
        ]))

        let spelling = NSMenuItem(title: "Spelling and Grammar", action: nil, keyEquivalent: "")
        spelling.submenu = NSMenu(title: "Spelling and Grammar")
        spelling.submenu?.addItem(item("Show Spelling and Grammar", #selector(NSText.showGuessPanel(_:)), ":"))
        spelling.submenu?.addItem(item("Check Document Now", #selector(NSText.checkSpelling(_:)), ";"))
        spelling.submenu?.addItem(.separator())
        spelling.submenu?.addItem(item("Check Spelling While Typing", #selector(NSTextView.toggleContinuousSpellChecking(_:))))
        main.addItem(menu("Edit", [
            item("Undo", Selector(("undo:")), "z"),
            item("Redo", Selector(("redo:")), "z", [.command, .shift]),
            .separator(),
            item("Cut", #selector(NSText.cut(_:)), "x"),
            item("Copy", #selector(NSText.copy(_:)), "c"),
            item("Paste", #selector(NSText.paste(_:)), "v"),
            item("Paste and Match Style", #selector(NSTextView.pasteAsPlainText(_:)), "v", [.command, .option, .shift]),
            item("Delete", #selector(NSText.delete(_:))),
            item("Select All", #selector(NSText.selectAll(_:)), "a"),
            .separator(),
            spelling,
        ]))

        main.addItem(menu("View", [
            item("Reload", #selector(EditorWindowController.reloadEditor(_:)), "r"),
            .separator(),
            item("Actual Size", #selector(EditorWindowController.zoomReset(_:)), "0"),
            item("Zoom In", #selector(EditorWindowController.zoomIn(_:)), "+"),
            item("Zoom Out", #selector(EditorWindowController.zoomOut(_:)), "-"),
            .separator(),
            item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ]))

        let window = menu("Window", [
            item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
            item("Zoom", #selector(NSWindow.performZoom(_:))),
            .separator(),
            item("Bring All to Front", #selector(NSApplication.arrangeInFront(_:))),
        ])
        NSApp.windowsMenu = window.submenu
        main.addItem(window)

        let help = menu("Help", [
            item("Billerbook Website", #selector(AppDelegate.openWebsite(_:)), target: d),
            item("Source Code on GitHub", #selector(AppDelegate.openSource(_:)), target: d),
            item("Report an Issue", #selector(AppDelegate.reportIssue(_:)), target: d),
        ])
        NSApp.helpMenu = help.submenu
        main.addItem(help)
        return main
    }
}
