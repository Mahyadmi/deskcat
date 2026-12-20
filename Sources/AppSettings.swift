import AppKit
import Combine

/// Everything the user can change. Saved automatically in UserDefaults.
final class AppSettings: ObservableObject {
    static let shared = AppSettings()
    private let d = UserDefaults.standard

    @Published var name: String { didSet { d.set(name, forKey: "name") } }
    @Published var coat: String { didSet { d.set(coat, forKey: "coat") } }
    @Published var size: Double { didSet { d.set(size, forKey: "size") } }
    @Published var follow: Bool { didSet { d.set(follow, forKey: "follow") } }
    @Published var activity: Double { didSet { d.set(activity, forKey: "activity") } }
    @Published var alwaysOnTop: Bool { didSet { d.set(alwaysOnTop, forKey: "alwaysOnTop") } }
    @Published var hearts: Bool { didSet { d.set(hearts, forKey: "hearts") } }
    @Published var purr: Bool { didSet { d.set(purr, forKey: "purr") } }
    @Published var meow: Bool { didSet { d.set(meow, forKey: "meow") } }
    @Published var volume: Double { didSet { d.set(volume, forKey: "volume") } }
    @Published var hasOnboarded: Bool { didSet { d.set(hasOnboarded, forKey: "hasOnboarded") } }
    @Published var customModel: Bool { didSet { d.set(customModel, forKey: "customModel") } }

    private init() {
        let d = UserDefaults.standard
        func b(_ k: String, _ v: Bool) -> Bool { d.object(forKey: k) as? Bool ?? v }
        func n(_ k: String, _ v: Double) -> Double { d.object(forKey: k) as? Double ?? v }
        name = d.string(forKey: "name") ?? "Mochi"
        coat = d.string(forKey: "coat") ?? "ginger"
        size = n("size", 1.0)
        follow = b("follow", true)
        activity = n("activity", 0.5)
        alwaysOnTop = b("alwaysOnTop", true)
        hearts = b("hearts", true)
        purr = b("purr", true)
        meow = b("meow", true)
        volume = n("volume", 0.6)
        hasOnboarded = b("hasOnboarded", false)
        customModel = b("customModel", false)
    }

    /// The part of the settings the 3D engine needs.
    var engineJSON: String {
        let dict: [String: Any] = [
            "scale": size, "follow": follow, "activity": activity,
            "coat": coat, "name": name.isEmpty ? "Your cat" : name, "hearts": hearts,
        ]
        guard let data = try? JSONSerialization.data(withJSONObject: dict),
              let s = String(data: data, encoding: .utf8) else { return "{}" }
        return s
    }

    static let coats: [CoatOption] = [
        CoatOption(id: "ginger", title: "Ginger", color: NSColor(red: 0.96, green: 0.64, blue: 0.32, alpha: 1)),
        CoatOption(id: "grey", title: "Grey", color: NSColor(red: 0.55, green: 0.58, blue: 0.63, alpha: 1)),
        CoatOption(id: "silver", title: "Silver", color: NSColor(red: 0.86, green: 0.88, blue: 0.90, alpha: 1)),
        CoatOption(id: "cream", title: "Cream", color: NSColor(red: 0.96, green: 0.89, blue: 0.76, alpha: 1)),
        CoatOption(id: "choc", title: "Chocolate", color: NSColor(red: 0.52, green: 0.31, blue: 0.19, alpha: 1)),
        CoatOption(id: "black", title: "Black", color: NSColor(red: 0.16, green: 0.15, blue: 0.18, alpha: 1)),
    ]

    static var supportFolder: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let url = base.appendingPathComponent("DeskCat", isDirectory: true)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    static var customModelURL: URL { supportFolder.appendingPathComponent("custom-cat.glb") }
}

struct CoatOption: Identifiable {
    let id: String
    let title: String
    let color: NSColor
}
