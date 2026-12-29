# Sourced by the Stop and SubagentStop hooks, with the hook's JSON in $input.

# Send the agent back to work, with stdin as the reason. Exit code 2 would not
# do: Claude Code ignores it when stderr happens to contain "No such file".
block() {
  jq -Rs '{decision: "block", reason: .}'
  exit 0
}

# Whether this stop was already sent back once; never do it twice.
already_sent_back() {
  [[ "$(jq -r '.stop_hook_active' <<<"$input")" == true ]]
}

# Print the agent's final report without the markdown around its lines. An agent
# with the SubagentHandback tool delivers the report there, and
# last_assistant_message is then only its closing text.
report() {
  local transcript
  transcript="$(jq -r '.agent_transcript_path // empty' <<<"$input")"
  {
    jq -r '.last_assistant_message // empty' <<<"$input"
    # The last line may still be being written, hence `fromjson?`.
    if [[ -f "$transcript" ]]; then
      jq -Rrn 'last(inputs | fromjson? | .message?.content? | arrays | .[]
        | select(.type? == "tool_use" and .name? == "SubagentHandback")
        | .input.message) // empty' "$transcript"
    fi
  } | sed -E 's/[*_`]//g; s/^[^[:alnum:]]*([0-9]+[.)][^[:alnum:]]*)?//'
}

# Whether the report has a LESSONS: line.
has_lessons() {
  local text
  text="$(report)"
  grep -q '^LESSONS:' <<<"$text"
}

# Whether the agent says it cannot continue, with the reason on the same or the
# next line. "BLOCKED: none" does not count.
is_blocked() {
  report | awk '
    /^BLOCKED:/ { sub(/^BLOCKED:[ \t]*/, ""); waiting = 1 }
    waiting && NF {
      if (tolower($0) !~ /^(none|no|n\/a|lessons:.*)[^a-z0-9]*$/) found = 1
      waiting = 0
    }
    END { exit !found }'
}
