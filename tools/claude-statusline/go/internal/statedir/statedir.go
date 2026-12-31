package statedir

import (
	"crypto/sha256"
	"encoding/hex"
	"strings"
)

const (
	productName  = "claude-statusline"
	instancesDir = "instances"
	keyBytes     = 8
	windows      = "windows"
)

type Places struct {
	GOOS   string
	Home   string
	Getenv func(string) string
}

func (p Places) Resolve(configured string) string {
	for _, explicit := range []string{p.env("CLAUDE_STATUSLINE_STATE_DIR"), strings.TrimSpace(configured)} {
		if p.isAbsolute(explicit) {
			return explicit
		}
	}
	if xdg := p.env("XDG_STATE_HOME"); p.isAbsolute(xdg) {
		return p.join(xdg, productName)
	}
	if p.GOOS != windows {
		if p.Home == "" {
			return ""
		}
		return p.join(p.Home, ".local", "state", productName)
	}
	if local := p.env("LOCALAPPDATA"); p.isAbsolute(local) {
		return p.join(local, productName, "state")
	}
	if p.Home == "" {
		return ""
	}
	return p.join(p.Home, "AppData", "Local", productName, "state")
}

func (p Places) ConfigDirectory() string {
	if explicit := p.env("CLAUDE_CONFIG_DIR"); explicit != "" {
		return explicit
	}
	if p.Home == "" {
		return ""
	}
	return p.join(p.Home, ".claude")
}

func (p Places) Instance(stateDirectory, configDirectory string) string {
	name := strings.TrimRight(configDirectory, "/")
	if p.GOOS == windows {
		name = strings.ToLower(strings.TrimRight(strings.ReplaceAll(configDirectory, "/", "\\"), "\\"))
	}
	key := sha256.Sum256([]byte(name))
	return p.join(stateDirectory, instancesDir, hex.EncodeToString(key[:keyBytes]))
}

func (p Places) env(name string) string {
	if p.Getenv == nil {
		return ""
	}
	return strings.TrimSpace(p.Getenv(name))
}

func (p Places) isAbsolute(path string) bool {
	if p.GOOS != windows {
		return strings.HasPrefix(path, "/")
	}
	if strings.HasPrefix(path, "\\\\") {
		return true
	}
	return len(path) >= 3 && isLetter(path[0]) && path[1] == ':' && (path[2] == '\\' || path[2] == '/')
}

func isLetter(c byte) bool {
	return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')
}

func (p Places) join(root string, parts ...string) string {
	separator, ends := "/", "/"
	if p.GOOS == windows {
		separator, ends = "\\", "\\/"
	}
	return strings.TrimRight(root, ends) + separator + strings.Join(parts, separator)
}
