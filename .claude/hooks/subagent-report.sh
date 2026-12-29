# Sourced by the SubagentStop hooks, with the hook's JSON in $input.

# Print the agent's final report. An agent that has the SubagentHandback tool
# delivers it there, and last_assistant_message is then only its closing text.
report() {
  jq -r '.last_assistant_message // empty' <<<"$input"
  local transcript
  transcript="$(jq -r '.agent_transcript_path // empty' <<<"$input")"
  [[ -f "$transcript" ]] || return 0
  jq -rn 'last(inputs | .message.content? | arrays | .[]
    | select(.type? == "tool_use" and .name? == "SubagentHandback")
    | .input.message) // empty' "$transcript" 2>/dev/null
}

# Whether the report has a line starting with "$1:", markdown decoration aside.
reports() {
  report | grep -qE "^[^[:alnum:]]*$1:"
}

# Whether the agent says it cannot continue. "BLOCKED: none" does not count.
is_blocked() {
  report | grep -E '^[^[:alnum:]]*BLOCKED:' |
    grep -qviE 'BLOCKED:[^[:alnum:]]*(none|no|n/a)?[^[:alnum:]]*$'
}

# Whether this stop was already sent back once; never do it twice.
already_sent_back() {
  [[ "$(jq -r '.stop_hook_active' <<<"$input")" == true ]]
}
