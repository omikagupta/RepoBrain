from repobrain.graph.understanding import observe


def test_observations_are_source_backed_and_skip_syntax_errors() -> None:
    imports, descriptions = observe(
        [
            ("invalid.py", "import"),
            (
                "main.py",
                '"""Read a configuration file."""\nimport pathlib\n'
                "from . import config\n",
            ),
            ("other.py", "import pathlib\n"),
        ]
    )
    assert [(entry.text, entry.path, entry.line) for entry in imports] == [
        ("pathlib", "main.py", 2),
        (".config", "main.py", 3),
    ]
    assert [(entry.text, entry.path, entry.line) for entry in descriptions] == [
        ("Read a configuration file.", "main.py", 1)
    ]
