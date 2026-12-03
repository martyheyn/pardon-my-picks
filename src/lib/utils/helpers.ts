import type { PublicUser } from './types';

// what a load function may send the browser about a user (see PublicUser). Fields are copied one by
// one rather than spread-and-delete, so a column added to User later stays server-side by default.
// self: the signed-in user looking at their own account - the only time email goes along
export function toPublicUser(
	user: { id: string; username: string; avatar: string | null; email: string | null },
	{ self }: { self: boolean }
): PublicUser {
	return {
		id: user.id,
		username: user.username,
		avatar: user.avatar,
		email: self ? user.email : null
	};
}

export function generateSecureRandomString(length: number): string {
	const bytes = new Uint8Array(length);
	crypto.getRandomValues(bytes);
	return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// the Postgres schema named by DATABASE_URL's ?schema= param, for the pg driver adapter. Prisma 6's
// engine read that param itself; Prisma 7's adapter ignores the URL's and only takes one passed in,
// and without it queries go to "public". undefined means the adapter default (public).
// URL.canParse rather than try/catch: an Invalid URL error carries the input, password and all
export function databaseSchema(databaseUrl: string | undefined): string | undefined {
	if (!databaseUrl || !URL.canParse(databaseUrl)) return undefined;
	return new URL(databaseUrl).searchParams.get('schema') || undefined;
}

// pg connection `options` that pin each session's TimeZone to UTC. The pg driver adapter writes a
// Date as UTC wall-clock time with no offset ('2026-12-06 18:00:00') and reads timestamptz values
// back as if they were UTC, so it assumes the session is UTC. On a database whose TimeZone isn't,
// every gameDate, updatedAt and session expiry would be stored hours off - while Prisma still reads
// it back looking right, so only mark-games.js and SQL now() checks would notice. Prisma 6 sent
// absolute instants and didn't need this
export const UTC_SESSION_OPTIONS = '-c TimeZone=UTC';

export function getDayOfWeek(): number {
	const date = new Date().toLocaleString('en-US', { timeZone: 'America/New_York' });
	return new Date(date).getDay();
}

export function isBettingOpen(dayOfWeek: number): boolean {
	return dayOfWeek !== 0 && dayOfWeek !== 1;
}

// where ?redirectTo= is allowed to send someone after they log in or sign up: paths on this site
// only, so a crafted link can't bounce a fresh login off to another site. Resolving against a
// placeholder origin catches the tricks a plain startsWith('/') misses - '//evil.com', '/\evil.com'
// and tabs or newlines that browsers strip out - since they all resolve to a different host
export function safeRedirectPath(target: string | null, fallback = '/'): string {
	if (!target || !target.startsWith('/')) return fallback;

	const placeholder = 'http://placeholder.invalid';
	const resolved = new URL(target, placeholder);
	if (resolved.origin !== placeholder) return fallback;

	return `${resolved.pathname}${resolved.search}${resolved.hash}`;
}

// gameDate is a real UTC instant - a Date from prisma, or an ISO string once it has gone through
// JSON - so comparing epoch millis gives the same answer no matter what timezone this runs in
export function hasGameStarted(gameDate: Date | string, now: Date = new Date()): boolean {
	return new Date(gameDate).getTime() <= now.getTime();
}

// the pickem page labels a new spread pick 'spread', but saved picks (and the odds board's market key)
// use 'spreads' - normalize before comparing so a saved spread and a new spread count as the same type
export function normalizePickType(type: string): 'spreads' | 'totals' | null {
	if (type === 'spread' || type === 'spreads') return 'spreads';
	if (type === 'totals') return 'totals';
	return null;
}

type SavedPick = { id: string; type: string; gameDate: Date | null };

export type PickSavePlan<T> =
	{ ok: true; deleteIds: string[]; newPicks: T[] } | { ok: false; message: string };

// works out what saving a user's 2 weekly picks should change, without touching the db:
// picks they kept stay as-is (same row, same line), dropped picks get deleted, and only brand new
// picks get created - so a pick whose game already started can stay put while the other one is swapped
export function planPickSave<T extends { id: string; type: string }>(
	savedPicks: SavedPick[],
	submittedPicks: T[],
	now: Date = new Date()
): PickSavePlan<T> {
	const submittedIds = new Set(submittedPicks.map((pick) => pick.id));
	if (submittedPicks.length !== 2 || submittedIds.size !== 2) {
		return { ok: false, message: 'You must make 2 picks per week' };
	}

	const savedIds = new Set(savedPicks.map((pick) => pick.id));
	const keptPicks = savedPicks.filter((pick) => submittedIds.has(pick.id));
	const droppedPicks = savedPicks.filter((pick) => !submittedIds.has(pick.id));
	const newPicks = submittedPicks.filter((pick) => !savedIds.has(pick.id));

	if (droppedPicks.some((pick) => pick.gameDate && hasGameStarted(pick.gameDate, now))) {
		return { ok: false, message: 'That game already kicked off, you are locked in on that pick' };
	}

	// kept picks use their saved type, so an edited request can't relabel a pick that's already in the db
	const finalTypes = [...keptPicks, ...newPicks].map((pick) => normalizePickType(pick.type));
	if (!finalTypes.includes('spreads') || !finalTypes.includes('totals')) {
		return { ok: false, message: 'Make one spread pick and one total pick' };
	}

	return { ok: true, deleteIds: droppedPicks.map((pick) => pick.id), newPicks };
}
