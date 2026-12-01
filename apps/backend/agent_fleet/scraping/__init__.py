"""Scrapling web scraping for agent runs (https://github.com/D4Vinci/Scrapling, BSD-3-Clause).

The runner starts `python -I -m agent_fleet.scraping` as a second MCP server when a run has web access.
It serves the Scrapling MCP tools (HTTP fetch with browser impersonation, stealth browser, sessions,
screenshots) with one extra guard: URLs that point to this computer or the local network are refused.
"""
