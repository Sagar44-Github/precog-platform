"""One error type for the whole /api/x API, so every error has the same JSON shape."""


class ApiError(Exception):

    """Raise this anywhere inside a route. The blueprint turns it into JSON.

    `details` (optional) carries structured failure information, for example the capacity numbers behind an
    over-capacity steganography request. It is added to the error object only when given, so older clients and
    tests that compare the exact error shape are unaffected.
    """

    def __init__(self, code, message, status=400, details=None):

        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.details = details

    def to_dict(self):
        error = {"code": self.code, "message": self.message}
        if self.details is not None:
            error["details"] = self.details
        return {"error": error}


class HookError(ApiError):
    """Raise this inside a role module (replay, containment ...) to send a clean error to the client."""
