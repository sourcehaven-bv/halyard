import Halyard
import SwiftUI

/// The host supplies the surrounding app menus. A value always belongs to
/// one scene. Invoking a stale menu item never switches the receiving page.
@MainActor
public struct ApplicationCommand: Identifiable {
    public let id: String
    public let title: String
    public let role: String?
    public let group: String?
    public enum Source { case subject, page, application, host }
    public var source: Source = .page
    public let selected: Bool
    public let run: @MainActor () -> Void
}

@MainActor
public struct ApplicationCommands {
    public var actions: [ApplicationCommand] = []
    public var destinations: [ApplicationCommand] = []
    public let find: @MainActor (Bool) -> Void
    public let home: @MainActor () -> Void
}

private struct CommandKey: FocusedValueKey { typealias Value = ApplicationCommands }
public extension FocusedValues {
    var halyardCommands: ApplicationCommands? {
        get { self[CommandKey.self] }
        set { self[CommandKey.self] = newValue }
    }
}

public extension LensItem {
    /// Ordinary table focus is distinct from explicit bulk selection.
    func commandSelection(_ ids: Set<ID>) {
        context.commandSubjects = ids
    }
}

public extension EnvironmentValues {
    /// Let a native host own shortcut assignment for its menus.
    @Entry var nativeCommandMenus: Bool = false
}

/// Host actions are local, never sent to or assigned shortcuts by the server.
public struct HostCommand: Identifiable, Sendable {
    public let id: String
    public let title: String
    public let run: @MainActor () -> Void
    public init(_ id: String, _ title: String, run: @escaping @MainActor () -> Void) {
        self.id = id
        self.title = title
        self.run = run
    }
}

public extension EnvironmentValues {
    @Entry var hostCommands: [HostCommand] = []
}

#if os(macOS)
@MainActor @Observable
final class CommandSources {
    var menu: PageContext?
    private var screens: [PageContext] = []
    var screen: PageContext? { screens.last }
    var resource: PageContext?

    func attach(_ page: PageContext) {
        if page.region == menuRegion { menu = page }
        else if page.region == nil, !screens.contains(where: { $0 === page }) { screens.append(page) }
    }

    func detach(_ page: PageContext) {
        if page === menu { menu = nil }
        screens.removeAll { $0 === page }
    }
}

extension EnvironmentValues {
    @Entry var commandSources: CommandSources? = nil
}

struct CommandRegistration: ViewModifier {
    @Environment(\.commandSources) private var sources
    let context: PageContext
    let held: Bool

    func body(content: Content) -> some View {
        content.onAppear { if !held { sources?.attach(context) } }
        .onChange(of: held) { _, value in
            if value { sources?.detach(context) } else { sources?.attach(context) }
        }.onDisappear { sources?.detach(context) }
    }
}

extension PageContext {
    func offeredCommands(application: Bool, active: @escaping @MainActor () -> Bool) -> [ApplicationCommand] {
        guard let page = session.page, session.gone == nil, !held else { return [] }
        let position = page.position
        var result: [ApplicationCommand] = []
        if selecting {
            for (action, subjects) in bulkEntries {
                result.append(ApplicationCommand(id: "bulk/" + action.id.string,
                    title: bulkLabel(action.label, subjects.count), role: action.commandHint()?.role, group: nil, selected: false) {
                        [weak self] in
                        guard let self, active(), selecting, bulkEntries.contains(where: { $0.action == action && $0.subjects == subjects }) else { return }
                        performBulk(action, shown: subjects)
                    })
            }
            return result
        }
        let subject = commandSubjects.count == 1 ? commandSubjects.first : nil
        func add(_ a: Action, _ target: ID?) {
            let hint = a.commandHint()
            guard !a.isFormAction, a.kind == "open" || a.kind == "submit",
                  !application || hint != nil else { return }
            let identity = hint?.id ?? ""
            let local = (application ? "app/" : "page/") + (target?.string ?? "") + "/" + a.id.string
            let title = hint?.label ?? ""
            result.append(ApplicationCommand(id: identity.isEmpty ? local : "named/" + identity,
                title: title.isEmpty ? a.label : title, role: hint?.role, group: hint?.group,
                source: application ? .application : (target == nil ? .page : .subject), selected: false) { [weak self] in
                    guard let self, active(), !selecting, !held, session.gone == nil, session.page?.position == position else { return }
                    if let target {
                        guard commandSubjects == [target], blockActions(target).contains(a) else { return }
                    } else if !pageActions.contains(a) { return }
                    perform(a, subject: target)
                })
        }
        if let subject, !application { for a in blockActions(subject) { add(a, subject) } }
        for a in pageActions { add(a, nil) }
        return result
    }
}

struct ApplicationCommandHost: ViewModifier {
    let host: Host
    let shell: Shell?
    @State private var sources = CommandSources()
    @State private var query: String?
    @State private var pending: ApplicationCommand?
    @Environment(\.halyardActive) private var active

    @Environment(\.hostCommands) private var local

    private var nav: Navigator { host.navigator }
    private var path: String? { commandsOf(shell, sources.screen?.session.page) }
    private var shared: Bool { path != nil && path == nav.menu }
    private var available: Bool {
        guard active, let top = nav.stack.last, let screen = sources.screen else { return false }
        return top.intent != "task" && top.path == screen.session.path && screen.session.page != nil
            && !screen.held && screen.actionConfirm == nil && screen.bulkConfirm == nil
            && sources.menu?.actionConfirm == nil && sources.resource?.actionConfirm == nil
            && screen.session.gone == nil && nav.pending == nil
    }

    private var commands: ApplicationCommands? {
        guard available, let screen = sources.screen else { return nil }
        var set = ApplicationCommands(find: { if available { query = $0 ? ">" : "" } }, home: { if available { nav.reset(nav.home) } })
        var offers = screen.offeredCommands(application: false) { [weak screen] in available && sources.screen === screen }
        if !screen.selecting, let path, let source = shared ? sources.menu : sources.resource,
           source.session.path == path {
            offers += source.offeredCommands(application: true) { [weak source] in
                available && self.path == path && (shared ? sources.menu : sources.resource) === source
            }
        }
        var seen = Set<String>()
        set.actions = offers.filter { seen.insert($0.id).inserted }
        set.actions += local.map { item in
            ApplicationCommand(id: "host/" + item.id, title: item.title, role: nil, group: nil, source: .host, selected: false) {
                if available, sources.screen === screen { item.run() }
            }
        }
        if let menu = nav.menuPage, let resolver = try? Resolver(menu) {
            let current = resolver.currentEntry(path: nav.anchorPath)
            set.destinations = resolver.menuEntries().map { entry in
                ApplicationCommand(id: "go/" + entry.id.string, title: entry.label, role: "open",
                    group: nil, selected: current?.id == entry.id) {
                    if available, sources.screen === screen, nav.menuPage == menu { nav.openMenuEntry(entry) }
                }
            }
        }
        return set
    }

    func body(content: Content) -> some View {
        content
            .environment(\.commandSources, sources)
            .focusedSceneValue(\.halyardCommands, query == nil ? commands : nil)
            .background {
                if let resource = sources.resource {
                    Color.clear.modifier(ActionConfirmDialog(context: resource))
                        .alert("Commands", isPresented: Binding(get: { resource.error != nil }, set: { if !$0 { resource.error = nil } })) {
                            Button("OK") { resource.error = nil }
                        } message: { Text(verbatim: resource.error ?? "") }
                }
            }
            .task(id: Resource(path: shared || !active ? nil : path, epoch: host.epoch)) {
                guard active, !shared, let path else { return }
                let context = PageContext(session: menuSession(host, path), renderers: host.renderers,
                    client: host.client, region: "_commands", hooks: ScreenHooks(navigate: { n, _ in
                        guard self.path == path, let to = n.to, validPath(to) else { return }
                        if n.intent == "task" { nav.open(to, intent: "task") } else { nav.reset(to) }
                    }, openRegion: { id, to, _ in nav.openEntry(to, region: id) }))
                sources.resource = context
                defer { if sources.resource === context { sources.resource = nil } }
                await context.session.watch()
            }
            .sheet(isPresented: Binding(get: { query != nil }, set: { if !$0 { query = nil } }), onDismiss: {
                let command = pending
                pending = nil
                command?.run()
            }) {
                if let commands {
                    CommandPalette(commandsOnly: query == ">", commands: commands, shell: shell, host: host) {
                        pending = $0
                        query = nil
                    }
                }
            }
    }

    private struct Resource: Equatable { let path: String?; let epoch: Int }
}

private struct CommandPalette: View {
    let commandsOnly: Bool
    let commands: ApplicationCommands
    let shell: Shell?
    let host: Host
    let choose: (ApplicationCommand) -> Void
    @State private var text = ""
    @State private var selection: String?
    @State private var results: [SearchResult] = []
    @FocusState private var focused: Bool
    @Environment(\.dismiss) private var dismiss

    private var matches: [ApplicationCommand] {
        let input = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let only = commandsOnly || input.hasPrefix(">")
        let needle = String(input.dropFirst(input.hasPrefix(">") ? 1 : 0)).trimmingCharacters(in: .whitespaces)
        let local = commands.actions + (only ? [] : commands.destinations)
        let hits = results.enumerated().map { index, result in
            ApplicationCommand(id: "hit/\\(index)", title: result.label, role: nil, group: result.detail, selected: false) {
                host.navigator.open(result.path)
            }
        }
        return (only ? [] : hits) + local.filter { needle.isEmpty || $0.title.localizedCaseInsensitiveContains(needle) }
    }

    var body: some View {
        let rows = matches
        VStack(spacing: 0) {
            HStack {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                TextField(commandsOnly ? "Find a command" : "Search or type > for commands", text: $text)
                    .textFieldStyle(.plain).font(.title3).focused($focused)
                    .onSubmit { if let item = rows.first(where: { $0.id == selection }) ?? rows.first { choose(item) } }
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
            }.padding()
            Divider()
            ScrollViewReader { reader in
                List(rows, selection: $selection) { item in
                    HStack {
                        Text(verbatim: item.title)
                        Spacer()
                        Text(verbatim: item.group ?? item.role ?? "").foregroundStyle(.secondary)
                    }.contentShape(Rectangle()).onTapGesture { choose(item) }
                }
                .onChange(of: selection) { _, id in if let id { reader.scrollTo(id) } }
                .overlay { if rows.isEmpty { ContentUnavailableView.search } }
            }
        }
        .frame(width: 520, height: 390)
        .onAppear { focused = true }
        .onMoveCommand { direction in
            guard !rows.isEmpty, direction == .up || direction == .down else { return }
            let i = rows.firstIndex { $0.id == selection } ?? -1
            selection = rows[min(rows.count - 1, max(0, i + (direction == .down ? 1 : -1)))].id
        }
        .task(id: text) {
            selection = nil
            results = []
            guard !commandsOnly, !text.trimmingCharacters(in: .whitespacesAndNewlines).hasPrefix(">"), let path = searchPath(shell, query: text) else { return }
            try? await Task.sleep(for: .milliseconds(200))
            guard !Task.isCancelled else { return }
            let page = try? await host.client.page(path)
            guard !Task.isCancelled else { return }
            results = page.flatMap { try? Resolver($0) }?.searchResults() ?? []
        }
    }
}
#endif
