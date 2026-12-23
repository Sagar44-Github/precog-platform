"""Secret photos: the phone sends a photo, with or without a message in it, and the laptop's Stego Lab has to find out.

The hiding, the six tests and the reading back are the Stego Lab's own code (addons/lab/stego_workshop.py). This module
only remembers which photos came from the phone, and keeps the answer from the laptop until it has decided. Everything is
in memory: a restart forgets it.
"""
import secrets
import threading
from collections import deque
from datetime import datetime, timezone

from ..errors import ApiError
from ..lab import stego_workshop

KEEP = 4             # photos per person
MAX_MESSAGE = 200    # bytes
WAYS = {"none": None, "easy": "row", "disguised": "gentle", "tough": "robust"}


def outcome(hidden, level):
    """What the tests' answer is worth, once the truth is known."""
    if level is None:
        return None
    if level == "unsure":
        return "unsure"
    return ("caught" if level == "found" else "fooled") if hidden else ("false_alarm" if level == "found" else "right")


class PhotoBox:
    def __init__(self, bench):
        self._bench, self._lock, self._sent = bench, threading.Lock(), {}

    def send(self, user, upload, way, text):
        if way not in WAYS:
            raise ApiError("bad_request", "'way' must be one of %s." % ", ".join(WAYS), 400)
        if not upload:
            raise ApiError("bad_request", "Attach the photo as the 'photo' form field.", 400)
        if stego_workshop.is_sound(upload):
            raise ApiError("invalid_image", "This is not a picture.", 400)
        method, password = WAYS[way], None
        if method is None:
            made = self._bench.receive(user, upload, "photo.jpg")
        else:
            text = (text or "").strip()
            if not 1 <= len(text.encode("utf-8")) <= MAX_MESSAGE:
                raise ApiError("bad_request", "Write a message of 1 to %d bytes." % MAX_MESSAGE, 400)
            password = secrets.token_hex(12) if method == "gentle" else None
            made = self._bench.hide(user, None, upload, "photo.jpg", text, None, None, method, password)
        photo = {"id": made["id"], "sent_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "width": made["width"], "height": made["height"],
                 "way": way, "password": password, "level": None, "open": False}
        with self._lock:
            self._sent.setdefault(user, deque(maxlen=KEEP)).appendleft(photo)
        return self._for_phone(photo)

    def _photos(self, user):
        """The photos whose pixels are still in memory."""
        with self._lock:
            return [p for p in self._sent.get(user, ()) if self._bench.holds(user, p["id"])]

    def _one(self, user, photo_id):
        for photo in self._photos(user):
            if photo["id"] == photo_id:
                return photo
        raise ApiError("not_found", "This photo is no longer in memory. Send it again.", 404)

    @staticmethod
    def _for_phone(photo):
        return {"id": photo["id"], "sent_at": photo["sent_at"], "way": photo["way"], "outcome": outcome(WAYS[photo["way"]] is not None, photo["level"])}

    def sent(self, user):
        return [self._for_phone(p) for p in self._photos(user)]

    def arrived(self, user):
        """The same photos for the laptop: nothing here tells whether a message is inside."""
        return [{key: p[key] for key in ("id", "sent_at", "width", "height", "level", "open")} for p in self._photos(user)]

    def check(self, user, photo_id):
        photo = self._one(user, photo_id)
        report = self._bench.inspect(user, photo_id, "after", None, None)
        photo["level"] = report["level"]
        return report

    def truth(self, user, photo_id):
        """After the tests have answered: the message, read out of the picture itself."""
        photo = self._one(user, photo_id)
        if photo["level"] is None:
            raise ApiError("not_checked", "Let the tests look at the photo first.", 409)
        photo["open"] = True
        hidden = WAYS[photo["way"]] is not None
        answer = {"hidden": hidden, "way": photo["way"], "outcome": outcome(hidden, photo["level"]), "text": None, "bytes": 0}
        if hidden:
            info, data = self._bench.reveal(user, photo_id, "after", None, None, photo["password"])
            answer.update(text=data.decode("utf-8"), bytes=info["bytes"], locked=info["locked"])
        return answer
