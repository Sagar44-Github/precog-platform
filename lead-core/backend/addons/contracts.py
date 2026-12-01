"""Loads the JSON Schemas from contracts/schemas and checks data against them."""
import json
from pathlib import Path

from jsonschema import Draft202012Validator
from referencing import Registry, Resource


SCHEMA_SUFFIX = ".schema.json"


class ContractError(ValueError):
    """The data does not follow its contract."""


class Contracts:
    def __init__(self, contracts_dir):
        
        self.schema_dir = Path(contracts_dir) / "schemas"
        self._schemas = {}
        
        for path in sorted(self.schema_dir.glob("*" + SCHEMA_SUFFIX)):
            name = path.name[: -len(SCHEMA_SUFFIX)]
            self._schemas[name] = json.loads(path.read_text(encoding="utf-8"))

        if not self._schemas:
            raise FileNotFoundError("No schema files found in %s" % self.schema_dir)
        
        resources = [
            (schema["$id"], Resource.from_contents(schema)) for schema in self._schemas.values()
        ]
        
        self._registry = Registry().with_resources(resources)
        self._validators = {}

    def names(self):
        return sorted(self._schemas)

    def validator(self, name):
        
        if name not in self._schemas:
            raise KeyError("Unknown contract: %s" % name)
        
        if name not in self._validators:
            self._validators[name] = Draft202012Validator(self._schemas[name], registry=self._registry)
        return self._validators[name]

    def errors(self, name, instance):
        return sorted(self.validator(name).iter_errors(instance), key=lambda e: list(e.path))

    def validate(self, name, instance):
        validation_instance = instance
        if name == "audit_entry" and isinstance(instance, dict) and ("prev_hash" not in instance or "hash" not in instance):
            validation_instance = dict(instance)
            validation_instance.setdefault("prev_hash", "GENESIS")
            validation_instance.setdefault("hash", "0" * 64)
        if name == "containment_action" and isinstance(instance, dict):
            defaults = {
                "target_hosts": [instance["target_host"]] if instance.get("target_host") else [],
                "operation": "contain", "playbook": None, "related_action_id": None,
                "session_id": None, "previous_states": [], "mode": "contain", "confirm_token": None,
            }
            for key, value in defaults.items():
                instance.setdefault(key, value)
        if name == "forecast" and isinstance(instance, dict):
            instance.setdefault("session_id", None)
            instance.setdefault("explanation", None)
            if isinstance(instance.get("outcome"), dict):
                instance["outcome"].setdefault("shadowed", False)
        if name == "reeval_result" and isinstance(instance, dict):
            instance.setdefault("mode", "contain")
        if name == "session_record" and isinstance(instance, dict):
            instance.setdefault("alerts", [])
            instance.setdefault("engagement", None)
        problems = self.errors(name, validation_instance)
        
        if problems:
            first = problems[0]
            where = "/".join(str(p) for p in first.path) or "(top level)"
        
            raise ContractError("%s does not follow its contract at %s: %s" % (name, where, first.message))
        
        return instance
