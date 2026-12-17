"""The short file-edit summary in tool.started events (for the dashboard's "Files changing" panel)."""

from agent_fleet.runner.event_mapper import PREVIEW_LINES, _file_change


def test_edit_counts_lines_and_keeps_a_preview():
    change = _file_change(
        "Edit",
        {
            "file_path": "shop/cart.py",
            "old_string": "    self.items.pop(sku, None)",
            "new_string": "    if sku not in self.items:\n        raise ValueError(sku)",
        },
    )
    assert change == {
        "path": "shop/cart.py",
        "added": 2,
        "removed": 1,
        "new_file": False,
        "preview": [
            {"kind": "del", "text": "    self.items.pop(sku, None)"},
            {"kind": "add", "text": "    if sku not in self.items:"},
            {"kind": "add", "text": "        raise ValueError(sku)"},
        ],
    }


def test_write_and_multi_edit():
    written = _file_change("Write", {"file_path": "a.txt", "content": "\n".join(str(i) for i in range(20))})
    assert written is not None
    assert written["new_file"] is True and written["added"] == 20 and written["removed"] == 0
    assert len(written["preview"]) == PREVIEW_LINES  # never the whole file

    multi = _file_change(
        "MultiEdit",
        {
            "file_path": "b.py",
            "edits": [{"old_string": "x", "new_string": "y\nz"}, {"old_string": "p", "new_string": ""}],
        },
    )
    assert multi is not None and multi["added"] == 2 and multi["removed"] == 2


def test_other_tools_and_bad_input_give_nothing():
    assert _file_change("Read", {"file_path": "a.py"}) is None
    assert _file_change("Edit", {"old_string": "a"}) is None
    assert _file_change("Edit", "not a dict") is None


def test_secrets_in_the_preview_are_redacted():
    change = _file_change(
        "Edit",
        {
            "file_path": "x.env",
            "old_string": "",
            "new_string": "API_KEY=sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789",
        },
    )
    assert change is not None
    assert "abcdefghijklmnop" not in change["preview"][0]["text"]
