package halyard

// Command describes an offered action for discovery. Its ID is local to
// the application, never the ID used to submit the action.
type Command struct {
	ID    string `json:"id,omitempty"`
	Role  string `json:"role,omitempty"`
	Label string `json:"label,omitempty"`
	Group string `json:"group,omitempty"`
}

// CommandsOf returns the active screen override or the shell default.
func CommandsOf(s *Shell, p *Page) string {
	if p != nil && ValidPath(p.CommandPath) {
		return p.CommandPath
	}
	if s != nil && ValidPath(s.CommandPath) {
		return s.CommandPath
	}
	return ""
}

// SetCommand adds a discovery hint without replacing other presentation properties.
func (a *Action) SetCommand(c Command) {
	if a.Props == nil {
		a.Props = Props{}
	}
	hint := map[string]any{}
	for k, v := range map[string]string{"id": c.ID, "role": c.Role, "group": c.Group, "label": c.Label} {
		if v != "" {
			hint[k] = v
		}
	}
	a.Props["command"] = hint
}

// CommandHint ignores malformed presentation data.
func (a *Action) CommandHint() *Command {
	p, ok := a.Props["command"].(map[string]any)
	if !ok {
		return nil
	}
	field := func(key string) string { v, _ := p[key].(string); return v }
	return &Command{ID: field("id"), Role: field("role"), Label: field("label"), Group: field("group")}
}
