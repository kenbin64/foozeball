export class MatchRules {
  constructor(onChange = () => {}) {
    this.onChange = onChange;
    this.configure({ mode: 'solo', target: 5, gamesToWin: 2, playerNames: [] });
  }

  configure({ mode = 'solo', target = 5, gamesToWin = 2, playerNames = [] } = {}) {
    this.mode = mode;
    this.target = Math.max(1, Number(target) || 5);
    this.gamesToWin = Math.max(1, Number(gamesToWin) || 2);
    this.playerNames = playerNames;
    this.points = { HOME: 0, AWAY: 0 };
    this.games = { HOME: 0, AWAY: 0 };
    this.lastScorer = '';
    this.server = 'HOME';
    this.round = 0;
    this.rolesSwapped = false;
    this.finished = false;
    this.emit();
  }

  emit() {
    this.onChange({
      mode: this.mode,
      target: this.target,
      gamesToWin: this.gamesToWin,
      points: { ...this.points },
      games: { ...this.games },
      server: this.server,
      round: this.round,
      rolesSwapped: this.rolesSwapped,
      finished: this.finished,
      lastScorer: this.lastScorer,
      playerNames: [...this.playerNames],
    });
  }

  restore(state) {
    if (!state || typeof state !== 'object') return;
    this.mode = state.mode || 'solo';
    this.target = Math.max(1, Number(state.target) || 5);
    this.gamesToWin = Math.max(1, Number(state.gamesToWin) || 2);
    this.points = {
      HOME: Math.max(0, Number(state.points?.HOME) || 0),
      AWAY: Math.max(0, Number(state.points?.AWAY) || 0),
    };
    this.games = {
      HOME: Math.max(0, Number(state.games?.HOME) || 0),
      AWAY: Math.max(0, Number(state.games?.AWAY) || 0),
    };
    this.server = state.server === 'AWAY' ? 'AWAY' : 'HOME';
    this.round = Math.max(0, Number(state.round) || 0);
    this.rolesSwapped = state.rolesSwapped === true;
    this.finished = state.finished === true;
    this.lastScorer = state.lastScorer || '';
    this.playerNames = Array.isArray(state.playerNames) ? state.playerNames.map(player => ({
      name: String(player?.name || 'Player').slice(0, 18),
      avatar: String(player?.avatar || '⚽'),
      bot: player?.bot === true,
      seat: Number.isInteger(player?.seat) ? player.seat : undefined,
    })) : [];
    this.emit();
  }

  goal(scoringTeam) {
    if (this.finished) return { ignored: true };
    const conceding = scoringTeam === 'HOME' ? 'AWAY' : 'HOME';
    this.points[scoringTeam] += 1;
    this.server = conceding;
    this.lastScorer = scoringTeam;
    let gameWon = false;
    let matchWon = false;
    if (this.points[scoringTeam] >= this.target) {
      this.games[scoringTeam] += 1;
      this.points = { HOME: 0, AWAY: 0 };
      this.rolesSwapped = !this.rolesSwapped;
      gameWon = true;
      if (this.games[scoringTeam] >= this.gamesToWin) {
        this.finished = true;
        matchWon = true;
      }
    }
    this.emit();
    return { scoringTeam, conceding, gameWon, matchWon, server: this.server };
  }

  nextThreePlayerRound() {
    if (this.mode !== 'three') return;
    this.round += 1;
    this.points = { HOME: 0, AWAY: 0 };
    this.games = { HOME: 0, AWAY: 0 };
    this.lastScorer = '';
    this.server = 'HOME';
    this.rolesSwapped = false;
    this.finished = false;
    this.emit();
  }
}
