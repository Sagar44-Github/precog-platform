"""Channel cryptography: X25519 key exchange, HKDF session key, AES-256-GCM with per-direction nonce counters.

Needs the `cryptography` package (already required by LEAD-CORE's signing module; pinned in graph/requirements.txt).

    private, public = generate_keypair()                       # raw 32-byte keys
    key = derive_session_key(private, peer_public, session_id) # same key on both sides
    box = ChannelCrypto(key, session_id)
    seq, ciphertext = box.encrypt(DIR_A2T, b"ls")              # seq counts 1, 2, 3 ... per direction
    box.decrypt(DIR_A2T, seq, ciphertext)                      # raises AuthenticationError if anything was changed

Associated data is the text  session_id|direction|seq . The 96-bit nonce is  direction id (4 bytes) || seq (8 bytes),
and seq only ever goes up per direction, so a (key, nonce) pair can never repeat. The two directions use different
nonce prefixes as well, so they cannot collide with each other.
"""
import threading

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

DIR_A2T = "attacker_to_target"
DIR_T2A = "target_to_attacker"
DIRECTIONS = {DIR_A2T: 1, DIR_T2A: 2}
HKDF_INFO = b"precog-channel-v1"
KEY_LEN = 32
MAX_SEQ = 2 ** 64 - 1


class CryptoError(ValueError):
    """Base class for channel crypto errors."""


class AuthenticationError(CryptoError):
    """Ciphertext, associated data or key did not authenticate."""


class NonceReuseError(CryptoError):
    """A sequence number (hence a nonce) was reused or went backwards."""


def generate_keypair():
    """Return (private_bytes, public_bytes), both raw 32-byte strings."""
    private = X25519PrivateKey.generate()
    return (private.private_bytes(serialization.Encoding.Raw, serialization.PrivateFormat.Raw, serialization.NoEncryption()),
            private.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw))


def derive_session_key(private_bytes, peer_public_bytes, session_id):
    """X25519 shared secret, then HKDF-SHA256 (salt = session id) to a 32-byte AES key."""
    if not isinstance(session_id, str) or not session_id:
        raise CryptoError("session_id must be non-empty text")
    try:
        shared = X25519PrivateKey.from_private_bytes(private_bytes).exchange(X25519PublicKey.from_public_bytes(peer_public_bytes))
    except (ValueError, TypeError) as exc:  # wrong length, low-order point (all-zero secret) ...
        raise CryptoError("key exchange failed: %s" % exc) from None
    return HKDF(algorithm=hashes.SHA256(), length=KEY_LEN, salt=session_id.encode("utf-8"), info=HKDF_INFO).derive(shared)


def associated_data(session_id, direction, seq):
    return ("%s|%s|%d" % (session_id, direction, seq)).encode("utf-8")


def _nonce(direction, seq):
    return DIRECTIONS[direction].to_bytes(4, "big") + seq.to_bytes(8, "big")


def _check_direction(direction):
    if direction not in DIRECTIONS:
        raise CryptoError("direction must be one of %s" % ", ".join(DIRECTIONS))


class ChannelCrypto:
    """One endpoint's view of the session. Keeps a send counter and a highest-accepted counter per direction."""

    def __init__(self, key, session_id):
        if not isinstance(key, (bytes, bytearray)) or len(key) != KEY_LEN:
            raise CryptoError("session key must be 32 bytes")
        if not isinstance(session_id, str) or not session_id:
            raise CryptoError("session_id must be non-empty text")
        self.session_id = session_id
        self._aead = AESGCM(bytes(key))
        self._lock = threading.Lock()
        self._sent = {d: 0 for d in DIRECTIONS}
        self._received = {d: 0 for d in DIRECTIONS}

    def next_seq(self, direction):
        _check_direction(direction)
        return self._sent[direction] + 1

    def encrypt(self, direction, plaintext, seq=None):
        """Encrypt with the next counter value; returns (seq, ciphertext_with_tag). An explicit seq must be higher than every earlier one."""
        _check_direction(direction)
        if not isinstance(plaintext, (bytes, bytearray)):
            raise TypeError("plaintext must be bytes")
        with self._lock:
            number = self._sent[direction] + 1 if seq is None else seq
            if isinstance(number, bool) or not isinstance(number, int) or number <= self._sent[direction] or number > MAX_SEQ:
                raise NonceReuseError("sequence %r would reuse a nonce (last used %d)" % (seq, self._sent[direction]))
            self._sent[direction] = number
            return number, self._aead.encrypt(_nonce(direction, number), bytes(plaintext), associated_data(self.session_id, direction, number))

    def decrypt(self, direction, seq, ciphertext, enforce_order=True):
        """Return the plaintext, or raise AuthenticationError. With enforce_order a replayed or older seq is refused."""
        _check_direction(direction)
        if isinstance(seq, bool) or not isinstance(seq, int) or not 0 < seq <= MAX_SEQ:
            raise AuthenticationError("invalid sequence number")
        with self._lock:
            if enforce_order and seq <= self._received[direction]:
                raise NonceReuseError("sequence %d was already seen (last %d)" % (seq, self._received[direction]))
            try:
                plaintext = self._aead.decrypt(_nonce(direction, seq), bytes(ciphertext), associated_data(self.session_id, direction, seq))
            except (InvalidTag, TypeError, ValueError):
                raise AuthenticationError("message failed authentication") from None
            self._received[direction] = max(self._received[direction], seq)
            return plaintext
