"""The decoy: a believable fake of the real host, with honeytoken files. Every response is simulated.

It answers the same commands as the real target (ls, cat, download) from a table of invented files. A few of
them are honeytokens: fake credentials and payroll.png, which carries a signed tag (honeytoken.py) tied to the
session. Everything an attacker takes is recorded for telemetry.
"""
import threading

from . import honeytoken, lsb
from .target import HOME, Reply, SimulatedHost

HONEYTOKEN_FILES = ("payroll.png", "passwords.txt", "id_rsa.bak")
STEGO_NOTE = b"SIMULATED-EXFIL: invented staff list, nothing real. " * 4
HIGH_ENTROPY_DUMP = bytes(range(256)) * 16


class Decoy(SimulatedHost):
    is_decoy = True

    def __init__(self, session_id, host_id="server-b", signer=None):
        self.session_id = session_id
        self.active = True
        self._signer = signer or honeytoken.default_signer()
        self._lock = threading.Lock()
        self.commands = []   # every command received
        self.taken = []      # [{"file", "honeytoken", "bytes"}] in the order the files were downloaded
        super().__init__(host_id, {
            HOME + "/notes.txt": "TODO: rotate the service account password\nTODO: renew the TLS certificate (expires in 11 days)\n",
            HOME + "/deploy.sh": "#!/bin/sh\n# simulated deployment script\nsystemctl restart webapp\n",
            HOME + "/.bash_history": "systemctl status webapp\nmysql -u backup -p\n",
            "/srv/app/db_config.env": "# SIMULATED decoy configuration, not real credentials\nDB_HOST=db.internal\nDB_NAME=payroll_demo\nDB_USER=payroll_reader\nDB_PASSWORD=FAKE-DECOY-ONLY-4821\n",
            HOME + "/passwords.txt": "# service accounts (SIMULATED honeytoken, not real credentials)\nsvc_backup : Wint3r-2026-Backup!\nsvc_deploy : D3ploy#Prod-77\n",
            HOME + "/id_rsa.bak": "-----BEGIN FAKE PRIVATE KEY-----\nSIMULATED-HONEYTOKEN-NOT-A-REAL-KEY\n-----END FAKE PRIVATE KEY-----\n",
            "/var/www/html/index.html": "<html><body><h1>Corporate Intranet</h1></body></html>\n",
            "/var/log/webapp.log": "2026-12-01T09:12:44Z INFO request /health 200\n2026-12-01T09:12:51Z INFO request /login 302\n",
            "/srv/share/q3-report.txt": "Q3 operations summary (simulated). Uptime 99.94%. No open incidents.\n",
            "/srv/share/hr/telemetry.bin": HIGH_ENTROPY_DUMP,
            "/srv/share/hr/payroll.png": self._tagged_png,
            "/srv/share/hr/org-chart.png": self._stego_png,
            "/srv/share/hr/readme.txt": "HR share. Payroll exports are scanned and stored as images.\n",
        })

    def _tagged_png(self, name):
        return self._signer.embed(honeytoken.cover_image(name), self.session_id)

    def _stego_png(self, name):
        """An image that hides an invented 'stolen' note in its pixels: what DETECT's LSB check should find."""
        return lsb.embed(honeytoken.cover_image(name), STEGO_NOTE)

    def stop(self):
        """Shut the decoy down (the Cut). It answers nothing afterwards."""
        self.active = False

    def handle(self, command):
        if not self.active:
            return Reply("decoy stopped", ok=False)
        with self._lock:
            self.commands.append(command)
        reply = super().handle(command)
        if reply.is_file:
            reply.honeytoken = reply.file_name in HONEYTOKEN_FILES
            with self._lock:
                self.taken.append({"file": reply.file_name, "honeytoken": reply.honeytoken, "bytes": len(reply.file_data)})
        return reply

    def honeytokens_taken(self):
        """Names of honeytoken files taken, each once, in order."""
        with self._lock:
            return list(dict.fromkeys(item["file"] for item in self.taken if item["honeytoken"]))

    def files_taken(self):
        with self._lock:
            return [dict(item) for item in self.taken]
