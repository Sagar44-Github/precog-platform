"""Simulated responders (graph_channel.target and graph_channel.decoy)."""
import pytest

from graph_channel import honeytoken, lsb
from graph_channel.decoy import Decoy
from graph_channel.honeytoken import HoneytokenSigner
from graph_channel.target import RealTarget

SIGNER = HoneytokenSigner(b"t" * 32)


def test_real_target_ls_cat_download():
    host = RealTarget()
    assert host.handle("whoami").text == "svc"
    assert "app.py" in host.handle("ls /srv/app").text
    assert "notes.txt" in host.handle("ls").text
    assert "q3-report.txt" in host.handle("ls /srv/share").text
    assert "Uptime" in host.handle("cat /srv/share/q3-report.txt").text
    reply = host.handle("download q3-report.txt")
    assert reply.is_file and reply.file_name == "q3-report.txt" and not reply.honeytoken
    assert host.handle("download network-diagram.png").file_data.startswith(b"\x89PNG")


@pytest.mark.parametrize("cmd", ["cat nothing.txt", "ls /nope", "download ghost", "rm -rf /", "cat", "download", "cat 'oops", "x" * 600])
def test_bad_commands_get_shell_errors_not_exceptions(cmd):
    reply = RealTarget().handle(cmd)
    assert reply.ok is False and not reply.is_file


def test_empty_command_and_non_text():
    assert RealTarget().handle("   ").text == ""
    assert RealTarget().handle(None).ok is False


def test_cat_of_a_binary_asks_for_download():
    assert RealTarget().handle("cat network-diagram.png").ok is False


def test_target_does_not_read_the_real_file_system(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    (tmp_path / "secret.txt").write_text("REAL", encoding="utf-8")
    assert RealTarget().handle("cat secret.txt").ok is False
    assert RealTarget().handle("cat /etc/passwd").ok is False


def test_real_target_has_no_honeytokens():
    host = RealTarget()
    assert host.handle("download payroll.png").ok is False


def test_decoy_answers_the_same_commands_and_looks_like_the_host():
    decoy = Decoy("ses-000001", signer=SIGNER)
    assert decoy.banner == RealTarget().banner and decoy.is_decoy
    assert decoy.handle("whoami").text == "svc"
    assert "SIMULATED decoy configuration" in decoy.handle("cat db_config.env").text
    assert "payroll.png" in decoy.handle("ls /srv/share/hr").text
    assert "svc_backup" in decoy.handle("cat passwords.txt").text
    assert decoy.handle("cat nothing").ok is False


def test_decoy_payroll_png_carries_a_traceable_honeytoken():
    decoy = Decoy("ses-000042", signer=SIGNER)
    reply = decoy.handle("download payroll.png")
    assert reply.is_file and reply.honeytoken
    assert SIGNER.trace(reply.file_data) == "ses-000042"
    assert lsb.has_payload(reply.file_data)


def test_decoy_records_files_taken_and_commands():
    decoy = Decoy("ses-000001", signer=SIGNER)
    decoy.handle("ls")
    decoy.handle("download payroll.png")
    decoy.handle("download notes.txt")
    decoy.handle("download payroll.png")
    assert decoy.commands == ["ls", "download payroll.png", "download notes.txt", "download payroll.png"]
    assert [t["file"] for t in decoy.files_taken()] == ["payroll.png", "notes.txt", "payroll.png"]
    assert decoy.honeytokens_taken() == ["payroll.png"]


def test_fake_secrets_are_clearly_marked_simulated():
    decoy = Decoy("ses-000001", signer=SIGNER)
    assert "SIMULATED" in decoy.handle("cat passwords.txt").text
    assert "SIMULATED" in decoy.handle("cat id_rsa.bak").text
