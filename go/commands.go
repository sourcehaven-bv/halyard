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
	if p != nil && ValidPath(p.Commands) {
		return p.Commands
	}
	if s != nil && ValidPath(s.Commands) {
		return s.Commands
	}
	return ""
}
