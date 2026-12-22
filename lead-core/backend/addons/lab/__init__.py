"""Interactive labs: traced cryptography, steganography, the cyber-range engine and results export."""


def lab_status():
    """Report whether each lab engine can run here: its own module and the role code it calls must import.

    Returns {name: "available"} or {name: "unavailable: <reason>"}; nothing is run or simulated.
    """
    checks = {
        "lab.crypto": ("addons.lab.crypto_lab", "addons.lab.crypto_tools", "addons.lab.crypto_attacks", "graph_channel.crypto"),
        "lab.stego": ("addons.lab.stego_lab", "graph_channel.lsb", "detect_events.stego"),
        "lab.range_engine": ("addons.lab.range_engine", "addons.lab.netgen"),
        "lab.results_export": ("addons.lab.routes",),
    }
    import importlib

    report = {}
    for name, modules in checks.items():
        try:
            for module in modules:
                importlib.import_module(module)
            report[name] = "available"
        except Exception as error:  # an optional role package may be missing in a trimmed install
            report[name] = "unavailable: %s" % type(error).__name__
    return report
