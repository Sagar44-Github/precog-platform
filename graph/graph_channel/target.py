"""The simulated real host: answers ls, cat and download with plausible, entirely invented content.

Nothing here touches the real file system or network. The "files" are strings and generated images held in memory.
The decoy (decoy.py) is built on the same SimulatedHost base so both answer with the same look and feel.
"""
import posixpath
import shlex
from dataclasses import dataclass

from . import honeytoken

HOME = "/home/svc"
COMMANDS = ("whoami", "ls", "cat", "download")
MAX_COMMAND_LEN = 512


@dataclass
class Reply:
    """What a host answers to one command."""
    text: str
    ok: bool = True
    file_name: str = None       # set when a file was handed over (download)
    file_data: bytes = None
    honeytoken: bool = False    # the file handed over was a honeytoken

    @property
    def is_file(self):
        return self.file_data is not None


class SimulatedHost:
    """A tiny read-only shell over an in-memory file table {absolute path: str | bytes | callable(name) -> bytes}."""

    banner = "SSH-2.0-OpenSSH_8.9p1 Ubuntu-3ubuntu0.6"
    is_decoy = False

    def __init__(self, host_id, files, cwd=HOME):
        self.host_id = host_id
        self._files = dict(files)
        self.cwd = cwd

    # ---------- helpers ----------
    def _resolve(self, path):
        return posixpath.normpath(path if path.startswith("/") else posixpath.join(self.cwd, path))

    def _children(self, directory):
        prefix = directory.rstrip("/") + "/"
        names = set()
        for path in self._files:
            if path.startswith(prefix):
                names.add(path[len(prefix):].split("/")[0] + ("/" if "/" in path[len(prefix):] else ""))
        return sorted(names)

    def _content(self, path):
        value = self._files[path]
        return value(posixpath.basename(path)) if callable(value) else value

    def _find(self, argument):
        """Resolve an argument to a file path: absolute, relative to the working directory, or a bare name found anywhere."""
        path = self._resolve(argument)
        if path in self._files:
            return path
        if "/" not in argument:
            matches = sorted(p for p in self._files if posixpath.basename(p) == argument)
            if matches:
                return matches[0]
        return None

    # ---------- the shell ----------
    def handle(self, command):
        """Run one command string and return a Reply. Unknown or malformed input gets a shell-style error, never an exception."""
        if not isinstance(command, str) or len(command) > MAX_COMMAND_LEN:
            return Reply("bash: command too long or not text", ok=False)
        try:
            words = shlex.split(command)
        except ValueError:
            return Reply("bash: syntax error: unterminated quote", ok=False)
        if not words:
            return Reply("")
        name, args = words[0], words[1:]
        if name == "whoami":
            if args:
                return Reply("whoami: extra operand '%s'" % args[0], ok=False)
            return self._whoami()
        if name == "ls":
            return self._ls(args)
        if name == "cat":
            return self._cat(args)
        if name == "download":
            return self._download(args)
        return Reply("bash: %s: command not found" % name[:40], ok=False)

    def _whoami(self):
        """Return a fixed simulated service identity; no host account is queried."""
        return Reply("svc")

    def _ls(self, args):
        target = self._resolve(args[0]) if args else self.cwd
        if target in self._files:
            return Reply(posixpath.basename(target))
        names = self._children(target)
        if not names:
            return Reply("ls: cannot access '%s': No such file or directory" % (args[0] if args else target), ok=False)
        return Reply("\n".join(names))

    def _cat(self, args):
        if not args:
            return Reply("cat: missing file operand", ok=False)
        path = self._find(args[0])
        if path is None:
            return Reply("cat: %s: No such file or directory" % args[0], ok=False)
        data = self._content(path)
        if isinstance(data, bytes):
            return Reply("cat: %s: binary file (use download)" % args[0], ok=False)
        return Reply(data)

    def _download(self, args):
        if len(args) != 1:
            return Reply("usage: download <file>", ok=False)
        path = self._find(args[0])
        if path is None:
            return Reply("download: %s: No such file or directory" % args[0], ok=False)
        data = self._content(path)
        data = data.encode("utf-8") if isinstance(data, str) else data
        name = posixpath.basename(path)
        return Reply("download: %s (%d bytes)" % (name, len(data)), file_name=name, file_data=data)


def _png(name):
    return honeytoken.cover_image(name)


class RealTarget(SimulatedHost):
    """The 'real' host behind the channel. Its files are invented stand-ins; none are honeytokens."""

    def __init__(self, host_id="server-b"):
        super().__init__(host_id, {
            HOME + "/notes.txt": "TODO: rotate the service account password\nTODO: renew the TLS certificate (expires in 11 days)\n",
            HOME + "/deploy.sh": "#!/bin/sh\n# simulated deployment script\nsystemctl restart webapp\n",
            HOME + "/.bash_history": "systemctl status webapp\ntail -n 50 /var/log/webapp.log\n",
            "/srv/app/app.py": "# simulated web application entry point\n",
            "/srv/app/requirements.txt": "flask==3.0.0\n",
            "/srv/app/templates/index.html": "<html><body>Service portal</body></html>\n",
            "/var/www/html/index.html": "<html><body><h1>Corporate Intranet</h1></body></html>\n",
            "/var/log/webapp.log": "2026-12-01T09:12:44Z INFO request /health 200\n2026-12-01T09:12:51Z INFO request /login 302\n",
            "/srv/share/q3-report.txt": "Q3 operations summary (simulated). Uptime 99.94%. No open incidents.\n",
            "/srv/share/network-diagram.png": _png,
        })
