type PitFight = { challenger: string; opponent: string };
type Invitation = PitFight & { expiresAt: number };

export class BlackglassPit {
  private fight: PitFight | null = null;
  private invitation: Invitation | null = null;

  current() { return this.fight; }
  pending(now: number) {
    if (this.invitation && this.invitation.expiresAt <= now) this.invitation = null;
    return this.invitation;
  }
  opponent(id: string) {
    return this.fight?.challenger === id ? this.fight.opponent : this.fight?.opponent === id ? this.fight.challenger : undefined;
  }
  permits(source: string, target: string) {
    const opponent = this.opponent(source);
    return opponent ? opponent === target : !this.opponent(target);
  }
  invite(challenger: string, opponent: string, now: number) {
    this.invitation = { challenger, opponent, expiresAt: now + 30_000 };
  }
  start(challenger: string, opponent: string) {
    this.invitation = null;
    this.fight = { challenger, opponent };
  }
  remove(id: string) {
    if (this.invitation?.challenger === id || this.invitation?.opponent === id) this.invitation = null;
    if (this.opponent(id)) this.fight = null;
  }
}
