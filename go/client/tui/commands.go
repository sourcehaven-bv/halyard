package tui

import (
	tea "charm.land/bubbletea/v2"
	halyard "github.com/sourcehaven-bv/halyard/go"
	"github.com/sourcehaven-bv/halyard/go/client/shell"
	"github.com/sourcehaven-bv/halyard/go/domain/action"
)

// The command page has the navigation behaviour of a menu but takes no
// space and never participates in the focus ring.
type commandSet struct{ resource *region }

func (cs *commandSet) sync(m *model, path string) {
	if menu := m.menuRegion(); menu != nil && path == menu.entry.Path {
		path = ""
	}
	if cs.resource != nil {
		if cs.resource.entry.Path == path {
			return
		}
		cs.resource.pv.close()
		cs.resource = nil
	}
	if path != "" {
		cs.resource = &region{entry: halyard.Region{ID: "_commands", Path: path}, rule: shell.RegionReset, pv: m.newPageView(path, "_commands")}
	}
}

func (cs *commandSet) source(m *model) *pageView {
	anchor := m.anchorPV()
	if anchor == nil || anchor.page == nil || m.top() != anchor {
		return nil
	}
	path := halyard.CommandsOf(m.shell, anchor.page)
	for _, rg := range []*region{cs.resource, m.menuRegion()} {
		if path != "" && rg != nil && rg.entry.Path == path {
			return rg.pv
		}
	}
	return nil
}

func (cs *commandSet) show(m *model) {
	pv := m.focusedPV()
	if pv == nil || pv.res == nil || m.top() != m.anchorPV() {
		return
	}
	if len(pv.marked) > 0 {
		m.bulkMenu(pv)
		return
	}
	var items []menuItem
	seen := map[string]bool{}
	add := func(src *pageView, acts []*halyard.Action, subject string, global bool) {
		for _, a := range acts {
			c := a.CommandHint()
			if action.IsFormAction(a) || (a.Kind != "open" && a.Kind != "submit") || (global && c == nil) {
				continue
			}
			label, group := a.Label, ""
			if c != nil {
				if c.ID != "" {
					if seen[c.ID] {
						continue
					}
					seen[c.ID] = true
				}
				if c.Label != "" {
					label = c.Label
				}
				group = c.Group
			}
			if label == "" {
				continue
			}
			page := src.page
			items = append(items, menuItem{label: Line(label), detail: Line(group), run: func(m *model) tea.Cmd {
				if src.page != page || src.res == nil || m.top() != m.anchorPV() {
					return nil
				}
				if global {
					if src != m.commands.source(m) {
						return nil
					}
					if a.Kind == "open" {
						to, ok := src.raw.Fill(rawAction(src, a), subject, "")
						if !ok {
							return nil
						}
						return m.openEntry(action.MenuEntry{Action: a, Path: to, Label: label})
					}
				} else if src != m.focusedPV() || subject != "" && subject != page.Subject && subject != src.selectedID() {
					return nil
				}
				return m.perform(src, a, subject)
			}})
		}
	}
	if r, ok := pv.selected(); ok && r.block != nil {
		add(pv, pv.blockActions(r.id()), r.id(), false)
	}
	add(pv, pv.pageActions(), pv.page.Subject, false)
	if src := m.commands.source(m); src != nil && src != pv && src.res != nil {
		add(src, src.pageActions(), src.page.Subject, true)
	}
	for _, entry := range m.menuEntries() {
		items = append(items, menuItem{label: Line(entry.Label), run: func(m *model) tea.Cmd {
			for _, e := range m.menuEntries() {
				if e.ID == entry.ID && e.Path == entry.Path {
					return m.openEntry(e)
				}
			}
			return nil
		}})
	}
	if len(items) > 0 {
		m.menu = picker(T("Commands"), items)
		m.menu.typeahead = true
	}
}
