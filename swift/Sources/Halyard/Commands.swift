/// Optional semantic information about an action. Never sent as authority.
public struct CommandHint: Codable, Equatable, Sendable {
    public var id: String?
    public var role: String?
    public var label: String?
    public var group: String?

    public init(id: String? = nil, role: String? = nil, label: String? = nil, group: String? = nil) {
        self.id = id
        self.role = role
        self.label = label
        self.group = group
    }
}

public func commandsOf(_ shell: Shell?, _ screen: Page?) -> String? {
    [screen?.commands, shell?.commands].compactMap { $0 }.first { validPath($0) }
}

public extension Action {
    func commandHint() -> CommandHint? {
        guard let c = props?["command"]?.objectValue else { return nil }
        return CommandHint(id: c["id"]?.stringValue, role: c["role"]?.stringValue,
            label: c["label"]?.stringValue, group: c["group"]?.stringValue)
    }
}
