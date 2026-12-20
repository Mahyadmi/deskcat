import AppKit
import Combine
import ServiceManagement
import SwiftUI
import UniformTypeIdentifiers

@main
@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    static func main() {
        let app = NSApplication.shared
        let delegate = AppDelegate()
        app.delegate = delegate
        app.setActivationPolicy(.accessory)   // lives in the menu bar, no Dock icon
        withExtendedLifetime(delegate) { app.run() }
    }

    let settings = AppSettings.shared
    private var cat: CatWindowController!
    private var treat: TreatController!
    private let sound = SoundEngine()
    private var statusItem: NSStatusItem!
    private var menu: NSMenu!
    private var statusLine: NSMenuItem!
    private var showHideItem: NSMenuItem!
    private var callItem: NSMenuItem!
    private var settingsWindow: NSWindow?
    private var welcomeWindow: NSWindow?
    private var bag = Set<AnyCancellable>()

    func applicationDidFinishLaunching(_ notification: Notification) {
        treat = TreatController()
        menu = NSMenu()
        statusLine = NSMenuItem(title: "", action: nil, keyEquivalent: "")
        cat = CatWindowController(settings: settings)
        cat.onStatus = { [weak self] text in self?.statusLine.title = text }
        cat.onSound = { [weak self] id in
            guard let self = self, id == "meow", self.settings.meow else { return }
            self.sound.meow()
        }
        cat.onPurr = { [weak self] on in
            guard let self = self else { return }
            self.sound.setPurring(on && self.settings.purr)
        }
        cat.onMenu = { [weak self] in self?.popUpMenu() }
        cat.onAte = { [weak self] in self?.treat.eaten() }
        treat.onLanded = { [weak self] p in self?.cat.treat(at: p) }
        treat.onExpired = { [weak self] in self?.cat.cancelTreat() }
        sound.volume = Float(settings.volume)

        setUpStatusItem()

        settings.objectWillChange
            .debounce(for: .milliseconds(60), scheduler: RunLoop.main)
            .sink { [weak self] _ in self?.settingsChanged() }
            .store(in: &bag)

        if !settings.hasOnboarded { showWelcome() }
    }

    func applicationWillTerminate(_ notification: Notification) {
        cat?.savePosition()
    }

    private func settingsChanged() {
        sound.volume = Float(settings.volume)
        cat.pushSettings()
        callItem.title = "Call \(displayName)"
    }

    private var displayName: String { settings.name.isEmpty ? "your cat" : settings.name }

    // MARK: - Menu bar

    private func setUpStatusItem() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        if let button = statusItem.button {
            let img = NSImage(systemSymbolName: "cat.fill", accessibilityDescription: "DeskCat")
            img?.isTemplate = true
            button.image = img
        }

        statusLine.isEnabled = false
        statusLine.title = "\(settings.name) is sitting"
        menu.addItem(statusLine)
        menu.addItem(.separator())

        menu.addItem(item("Give a Treat", "fish", #selector(giveTreat)))
        callItem = item("Call \(displayName)", "hand.wave", #selector(callCat))
        menu.addItem(callItem)
        showHideItem = item("Hide Cat", "eye.slash", #selector(toggleVisible))
        menu.addItem(showHideItem)
        menu.addItem(.separator())
        let settingsItem = item("Settings…", "gearshape", #selector(openSettings))
        settingsItem.keyEquivalent = ","
        menu.addItem(settingsItem)
        menu.addItem(.separator())
        let quit = NSMenuItem(title: "Quit DeskCat", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        menu.addItem(quit)

        menu.delegate = self
        statusItem.menu = menu
    }

    private func item(_ title: String, _ symbol: String, _ action: Selector) -> NSMenuItem {
        let it = NSMenuItem(title: title, action: action, keyEquivalent: "")
        it.target = self
        it.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)
        return it
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        showHideItem.title = cat.isVisible ? "Hide Cat" : "Show Cat"
        showHideItem.image = NSImage(systemSymbolName: cat.isVisible ? "eye.slash" : "eye", accessibilityDescription: nil)
        callItem.title = "Call \(displayName)"
    }

    private func popUpMenu() {
        menuNeedsUpdate(menu)
        menu.popUp(positioning: nil, at: NSEvent.mouseLocation, in: nil)
    }

    // MARK: - Actions

    @objc private func giveTreat() {
        if !cat.isVisible { cat.show() }
        treat.drop(at: NSEvent.mouseLocation)
    }

    @objc private func callCat() { cat.callOver() }

    @objc private func toggleVisible() {
        if cat.isVisible { cat.hide(); treat.remove(animated: false) } else { cat.show() }
    }

    @objc func openSettings() {
        if settingsWindow == nil {
            let view = SettingsView(settings: settings, actions: makeActions())
            let w = NSWindow(contentViewController: NSHostingController(rootView: view))
            w.title = "DeskCat Settings"
            w.styleMask = [.titled, .closable, .miniaturizable]
            w.isReleasedWhenClosed = false
            w.center()
            settingsWindow = w
        }
        NSApp.activate(ignoringOtherApps: true)
        settingsWindow?.makeKeyAndOrderFront(nil)
    }

    func showWelcome() {
        if welcomeWindow == nil {
            let view = WelcomeView(settings: settings) { [weak self] in
                self?.settings.hasOnboarded = true
                self?.welcomeWindow?.close()
            }
            let w = NSWindow(contentViewController: NSHostingController(rootView: view))
            w.title = "Welcome to DeskCat"
            w.styleMask = [.titled, .closable, .fullSizeContentView]
            w.titlebarAppearsTransparent = true
            w.titleVisibility = .hidden
            w.isMovableByWindowBackground = true
            w.isReleasedWhenClosed = false
            w.center()
            welcomeWindow = w
        }
        NSApp.activate(ignoringOtherApps: true)
        welcomeWindow?.makeKeyAndOrderFront(nil)
    }

    private func makeActions() -> SettingsActions {
        SettingsActions(
            chooseModel: { [weak self] in self?.chooseCustomModel() },
            resetModel: { [weak self] in
                guard let self = self else { return }
                self.settings.customModel = false
                try? FileManager.default.removeItem(at: AppSettings.customModelURL)
                self.cat.resetModel()
            },
            resetPosition: { [weak self] in self?.cat.resetPosition() },
            showWelcome: { [weak self] in self?.showWelcome() },
            testMeow: { [weak self] in self?.sound.meow() },
            testPurr: { [weak self] in
                guard let self = self else { return }
                self.sound.setPurring(true)
                Task { @MainActor [weak self] in
                    try? await Task.sleep(nanoseconds: 2_500_000_000)
                    self?.sound.setPurring(false)
                }
            }
        )
    }

    private func chooseCustomModel() {
        let panel = NSOpenPanel()
        panel.title = "Choose a 3D cat (.glb)"
        panel.allowedContentTypes = [UTType(filenameExtension: "glb") ?? .data]
        panel.allowsMultipleSelection = false
        NSApp.activate(ignoringOtherApps: true)
        guard panel.runModal() == .OK, let url = panel.url else { return }
        do {
            let dest = AppSettings.customModelURL
            try? FileManager.default.removeItem(at: dest)
            try FileManager.default.copyItem(at: url, to: dest)
            settings.customModel = true
            try cat.loadCustomModel(from: dest)
        } catch {
            let a = NSAlert()
            a.messageText = "Couldn't load that model"
            a.informativeText = error.localizedDescription
            a.runModal()
        }
    }
}

/// Things the Settings window can ask the app to do.
struct SettingsActions {
    var chooseModel: () -> Void
    var resetModel: () -> Void
    var resetPosition: () -> Void
    var showWelcome: () -> Void
    var testMeow: () -> Void
    var testPurr: () -> Void
}

enum LoginItem {
    static var isEnabled: Bool { SMAppService.mainApp.status == .enabled }
    static func set(_ on: Bool) -> String? {
        do {
            if on { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }
            return nil
        } catch {
            return "Move DeskCat to your Applications folder and open it from there, then try again. (\(error.localizedDescription))"
        }
    }
}
