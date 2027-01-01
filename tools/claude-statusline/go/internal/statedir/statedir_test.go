package statedir

import "testing"

func places(goos, home string, env map[string]string) Places {
	return Places{GOOS: goos, Home: home, Getenv: func(name string) string { return env[name] }}
}

func TestResolvePrecedence(t *testing.T) {
	const linuxHome, windowsHome = "/srv/home", `C:\Users\u`
	cases := []struct {
		name       string
		goos       string
		configured string
		env        map[string]string
		want       string
	}{
		{"linux default", "linux", "", nil, "/srv/home/.local/state/claude-statusline"},
		{"linux xdg", "linux", "", map[string]string{"XDG_STATE_HOME": "/srv/state/"}, "/srv/state/claude-statusline"},
		{"linux relative xdg", "linux", "", map[string]string{"XDG_STATE_HOME": "state"}, "/srv/home/.local/state/claude-statusline"},
		{"linux setting before xdg", "linux", "/srv/set", map[string]string{"XDG_STATE_HOME": "/srv/state"}, "/srv/set"},
		{"linux relative setting", "linux", "set", nil, "/srv/home/.local/state/claude-statusline"},
		{"linux variable before setting", "linux", "/srv/set", map[string]string{"CLAUDE_STATUSLINE_STATE_DIR": "/srv/env"}, "/srv/env"},
		{"windows default", "windows", "", map[string]string{"LOCALAPPDATA": `D:\Local`}, `D:\Local\claude-statusline\state`},
		{"windows without LOCALAPPDATA", "windows", "", nil, `C:\Users\u\AppData\Local\claude-statusline\state`},
		{"windows xdg", "windows", "", map[string]string{"XDG_STATE_HOME": `D:/state`}, `D:/state\claude-statusline`},
		{"windows relative xdg", "windows", "", map[string]string{"XDG_STATE_HOME": `state`}, `C:\Users\u\AppData\Local\claude-statusline\state`},
		{"windows path of linux", "windows", "/srv/set", nil, `C:\Users\u\AppData\Local\claude-statusline\state`},
		{"windows network path", "windows", `\\server\share`, nil, `\\server\share`},
		{"windows variable before setting", "windows", `D:\set`, map[string]string{"CLAUDE_STATUSLINE_STATE_DIR": `D:\env`}, `D:\env`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			home := linuxHome
			if tc.goos == "windows" {
				home = windowsHome
			}
			if got := places(tc.goos, home, tc.env).Resolve(tc.configured); got != tc.want {
				t.Fatalf("got %q, want %q", got, tc.want)
			}
		})
	}
}

func TestNothingIsKnownWithoutAHome(t *testing.T) {
	for _, goos := range []string{"linux", "windows"} {
		p := places(goos, "", nil)
		if got := p.Resolve("") + p.ConfigDirectory(); got != "" {
			t.Fatalf("%s: got %q, want nothing", goos, got)
		}
	}
}

func TestConfigDirectoryPrefersTheVariable(t *testing.T) {
	custom := places("linux", "/srv/home", map[string]string{"CLAUDE_CONFIG_DIR": "/srv/custom"})
	if got := custom.ConfigDirectory(); got != "/srv/custom" {
		t.Fatalf("got %q", got)
	}
	if got := places("windows", `C:\Users\u`, nil).ConfigDirectory(); got != `C:\Users\u\.claude` {
		t.Fatalf("got %q", got)
	}
}

func TestEachConfigDirectoryHasItsOwnInstance(t *testing.T) {
	linux := places("linux", "/srv/home", nil)
	if linux.Instance("/srv/state", "/srv/a") == linux.Instance("/srv/state", "/srv/A") {
		t.Fatal("two directories share an instance")
	}
	if linux.Instance("/srv/state", "/srv/a") != linux.Instance("/srv/state", "/srv/a/") {
		t.Fatal("a trailing slash changed the instance")
	}
	windows := places("windows", `C:\Users\u`, nil)
	if windows.Instance(`D:\state`, `C:\A`) != windows.Instance(`D:\state`, `c:/a/`) {
		t.Fatal("two spellings of one Windows directory have different instances")
	}
}
