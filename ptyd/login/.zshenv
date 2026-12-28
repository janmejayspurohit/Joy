if [[ -n ${JOY_TERMINAL_ZDOTDIR-} ]]; then
  export ZDOTDIR="$JOY_TERMINAL_ZDOTDIR"
else
  unset ZDOTDIR
fi
unset JOY_TERMINAL_ZDOTDIR

typeset -g _joy_resume_provider="${JOY_TERMINAL_RESUME_PROVIDER-}"
typeset -g _joy_resume_id="${JOY_TERMINAL_RESUME_ID-}"
unset JOY_TERMINAL_RESUME_PROVIDER JOY_TERMINAL_RESUME_ID

[[ -f "${ZDOTDIR:-$HOME}/.zshenv" ]] && source "${ZDOTDIR:-$HOME}/.zshenv"

autoload -Uz add-zsh-hook
function _joy_terminal_ready {
  add-zsh-hook -d precmd _joy_terminal_ready
  local provider="$_joy_resume_provider" session_id="$_joy_resume_id"
  unset _joy_resume_provider _joy_resume_id

  if (( ! ${+aliases[codex]} && ! ${+functions[codex]} )); then
    function codex {
      printf '\033]777;joy-codex-reset\007'
      command codex -c 'tui.terminal_title=["app-name","thread-id"]' "$@"
      local result=$?
      printf '\033]777;joy-codex-reset\007'
      return "$result"
    }
  fi

  # Previews that a chat on the Studio opens come back to this terminal, over the same connection.
  if (( ! ${+functions[ssh]} )); then
    function ssh {
      if [[ -z ${JOY_TERMINAL-} ]] || ! command ssh -G "$@" 2>/dev/null | command grep -qx 'host studio'; then
        command ssh "$@"
        return
      fi
      local control="${JOY_HOME:-$HOME/.joy}/control" key="${$(/usr/bin/uuidgen)//-/}"
      key="${key:l}"
      (umask 077; print -rn -- "$JOY_TERMINAL" > "$control/ssh-$key")
      {
        LC_JOY="$key" command ssh -o SendEnv=LC_JOY -R "/tmp/joy-$key.sock:$control/remote.sock" "$@"
      } always {
        command rm -f "$control/ssh-$key"
      }
    }
  fi

  case "$provider" in
    codex) codex -c 'tui.resume_cwd="session"' resume "$session_id" ;;
    claude) claude --resume "$session_id" ;;
  esac
  return 0
}
add-zsh-hook precmd _joy_terminal_ready
