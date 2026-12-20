import AppKit
import SwiftUI

// MARK: - Shared pieces

struct CoatPicker: View {
    @Binding var selection: String

    var body: some View {
        HStack(spacing: 16) {
            ForEach(AppSettings.coats) { coat in
                Button {
                    selection = coat.id
                } label: {
                    VStack(spacing: 6) {
                        Circle()
                            .fill(Color(nsColor: coat.color))
                            .frame(width: 30, height: 30)
                            .overlay(Circle().stroke(Color.primary.opacity(0.15), lineWidth: 1))
                            .overlay(
                                Circle()
                                    .stroke(Color.accentColor, lineWidth: selection == coat.id ? 3 : 0)
                                    .padding(-4)
                            )
                        Text(coat.title)
                            .font(.caption)
                            .foregroundStyle(selection == coat.id ? Color.primary : Color.secondary)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .help(coat.title)
            }
        }
        .padding(.vertical, 6)
    }
}

private struct Caption: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text).font(.caption).foregroundStyle(.secondary)
    }
}

// MARK: - Settings window

struct SettingsView: View {
    @ObservedObject var settings: AppSettings
    let actions: SettingsActions

    var body: some View {
        TabView {
            CatTab(settings: settings, actions: actions)
                .tabItem { Label("Cat", systemImage: "cat") }
            BehaviourTab(settings: settings)
                .tabItem { Label("Behaviour", systemImage: "sparkles") }
            SoundTab(settings: settings, actions: actions)
                .tabItem { Label("Sound", systemImage: "speaker.wave.2") }
            GeneralTab(actions: actions)
                .tabItem { Label("General", systemImage: "gearshape") }
            AboutTab()
                .tabItem { Label("About", systemImage: "info.circle") }
        }
        .frame(width: 540, height: 460)
    }
}

private struct CatTab: View {
    @ObservedObject var settings: AppSettings
    let actions: SettingsActions

    var body: some View {
        Form {
            Section {
                TextField("Name", text: $settings.name)
            }
            Section("Fur") {
                CoatPicker(selection: $settings.coat)
            }
            Section("Size") {
                HStack(spacing: 10) {
                    Image(systemName: "cat.fill").font(.caption).foregroundStyle(.secondary)
                    Slider(value: $settings.size, in: 0.6...1.8)
                    Image(systemName: "cat.fill").font(.title2).foregroundStyle(.secondary)
                }
            }
            Section("3D model") {
                LabeledContent("Current model") {
                    Text(settings.customModel ? "Your own cat" : "Built-in cat")
                }
                HStack {
                    Button("Use Your Own Cat (.glb)…") { actions.chooseModel() }
                    if settings.customModel {
                        Button("Back to Built-in Cat") { actions.resetModel() }
                    }
                }
                Caption("Any rigged 3D cat in .glb format works. Animations named idle, walk, run, jump, sit, sleep, eat, call and attack are used automatically.")
            }
        }
        .formStyle(.grouped)
    }
}

private struct BehaviourTab: View {
    @ObservedObject var settings: AppSettings

    var body: some View {
        Form {
            Section {
                Toggle("Follow my cursor", isOn: $settings.follow)
                Caption(settings.follow
                        ? "\(nameOrCat) walks after your cursor and keeps an eye on it."
                        : "\(nameOrCat) wanders around on its own and still watches your cursor.")
            }
            Section("Personality") {
                HStack(spacing: 10) {
                    Text("Lazy").font(.caption).foregroundStyle(.secondary)
                    Slider(value: $settings.activity, in: 0...1)
                    Text("Playful").font(.caption).foregroundStyle(.secondary)
                }
                Caption("Playful cats pounce more often and stay awake longer. Lazy cats sit down quickly and nap a lot.")
            }
            Section("Where it lives") {
                Toggle("Stay on top of windows", isOn: $settings.alwaysOnTop)
                Caption("Turn this off to keep the cat on your desktop, behind your app windows.")
            }
            Section("Effects") {
                Toggle("Show hearts when petted", isOn: $settings.hearts)
            }
        }
        .formStyle(.grouped)
    }

    private var nameOrCat: String { settings.name.isEmpty ? "Your cat" : settings.name }
}

private struct SoundTab: View {
    @ObservedObject var settings: AppSettings
    let actions: SettingsActions

    var body: some View {
        Form {
            Section {
                Toggle("Purr when petted", isOn: $settings.purr)
                Toggle("Meow when clicked", isOn: $settings.meow)
            }
            Section("Volume") {
                HStack(spacing: 10) {
                    Image(systemName: "speaker.fill").foregroundStyle(.secondary)
                    Slider(value: $settings.volume, in: 0...1)
                    Image(systemName: "speaker.wave.3.fill").foregroundStyle(.secondary)
                }
                HStack {
                    Button("Play Meow") { actions.testMeow() }
                    Button("Play Purr") { actions.testPurr() }
                }
            }
        }
        .formStyle(.grouped)
    }
}

private struct GeneralTab: View {
    let actions: SettingsActions
    @State private var loginOn = LoginItem.isEnabled
    @State private var loginError: String?

    var body: some View {
        Form {
            Section {
                Toggle("Open DeskCat at login", isOn: Binding(
                    get: { loginOn },
                    set: { newValue in
                        loginError = LoginItem.set(newValue)
                        loginOn = LoginItem.isEnabled
                    }
                ))
                if let e = loginError {
                    Text(e).font(.caption).foregroundStyle(.red)
                }
            }
            Section {
                Button("Move the Cat Back to Its Corner") { actions.resetPosition() }
                Button("Show the Welcome Screen") { actions.showWelcome() }
            }
            Section("Tips") {
                Caption("Pet: move the cursor back and forth over the cat.\nClick: it meows. Drag: pick it up and carry it.\nWiggle the cursor near it: it pounces.\nRight-click the cat for this menu at any time.")
            }
        }
        .formStyle(.grouped)
    }
}

private struct AboutTab: View {
    var body: some View {
        VStack(spacing: 12) {
            Image(nsImage: NSApp.applicationIconImage)
                .resizable()
                .frame(width: 96, height: 96)
            Text("DeskCat")
                .font(.system(size: 26, weight: .bold, design: .rounded))
            Text("Version \(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0")")
                .foregroundStyle(.secondary)
            Text("A 3D cat that lives on your desktop.")
            Divider().padding(.horizontal, 60)
            VStack(spacing: 4) {
                Caption("3D cat model by Vuena, CC0 (public domain)")
                Caption("3D engine: three.js (MIT licence)")
                Caption("Made by Mahyad Mirzabagheri")
            }
            if let url = URL(string: "https://mahyad.uk") {
                Link("mahyad.uk", destination: url).font(.caption)
            }
        }
        .padding(30)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

// MARK: - Welcome window

struct WelcomeView: View {
    @ObservedObject var settings: AppSettings
    var onDone: () -> Void

    var body: some View {
        VStack(spacing: 22) {
            Image(nsImage: NSApp.applicationIconImage)
                .resizable()
                .frame(width: 112, height: 112)
                .shadow(color: .black.opacity(0.18), radius: 10, y: 5)
            VStack(spacing: 6) {
                Text("Meet your desktop cat")
                    .font(.system(size: 28, weight: .bold, design: .rounded))
                Text("It lives on your screen, follows your cursor, and loves attention.")
                    .foregroundStyle(.secondary)
            }
            HStack(alignment: .top, spacing: 30) {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Name").font(.headline)
                    TextField("Name", text: $settings.name)
                        .textFieldStyle(.roundedBorder)
                        .frame(width: 180)
                }
                VStack(alignment: .leading, spacing: 4) {
                    Text("Fur").font(.headline)
                    CoatPicker(selection: $settings.coat)
                }
            }
            HStack(alignment: .top, spacing: 14) {
                Tip(symbol: "cursorarrow.motionlines", title: "Follows you", text: "Watches your cursor and walks after it.")
                Tip(symbol: "hand.draw", title: "Pet it", text: "Move the cursor back and forth over it.")
                Tip(symbol: "hand.tap", title: "Click & drag", text: "Click to say hi. Drag to carry it.")
                Tip(symbol: "fish", title: "Treats", text: "Menu bar cat → Give a Treat.")
            }
            Button(action: onDone) {
                Text("Let's go!").frame(width: 200)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            .keyboardShortcut(.defaultAction)
        }
        .padding(.horizontal, 36)
        .padding(.top, 40)
        .padding(.bottom, 30)
        .frame(width: 680)
        .background(
            LinearGradient(colors: [Color.orange.opacity(0.10), Color.clear], startPoint: .top, endPoint: .bottom)
        )
    }
}

private struct Tip: View {
    let symbol: String
    let title: String
    let text: String

    var body: some View {
        VStack(spacing: 8) {
            Image(systemName: symbol)
                .font(.system(size: 22, weight: .medium))
                .foregroundStyle(Color.orange)
                .frame(width: 46, height: 46)
                .background(RoundedRectangle(cornerRadius: 12).fill(Color.orange.opacity(0.13)))
            Text(title).font(.subheadline.weight(.semibold))
            Text(text)
                .font(.caption)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(width: 136)
    }
}
