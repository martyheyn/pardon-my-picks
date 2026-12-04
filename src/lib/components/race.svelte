<script lang="ts">
	import { page } from '$app/state';
	import {
		RACE_FINISH_WEEK,
		raceFinishPoints,
		raceLaneHeights,
		raceStandingsAt,
		type RaceWeek,
		type WinLossPush
	} from '$lib/utils/host-stats';
	import type { RaceSeason } from '$lib/utils/types';

	// 0 is the stats page's All Time - there's no race for that
	let { raceYear }: { raceYear: number } = $props();

	// the week page shows the race as it stood after that week, anywhere else the whole season
	let viewedWeek = $derived(page.params.week ? Number(page.params.week) : RACE_FINISH_WEEK);

	// the whole season comes back in one request, so moving between weeks never fetches again - this
	// effect only reads raceYear
	let season = $state<RaceSeason | null>(null);
	$effect(() => {
		const year = raceYear;
		season = null;
		if (!year) return;

		// aborted when the year changes, so a slow reply for the old year can't land on top of the new one
		const controller = new AbortController();
		fetch(`/api/race-results?year=${year}`, { signal: controller.signal })
			.then((response) => {
				if (!response.ok) throw new Error(`race results answered ${response.status}`);
				return response.json();
			})
			.then((data: RaceSeason) => {
				season = data;
			})
			.catch((err) => {
				if (!controller.signal.aborted) console.error('Failed to fetch race results:', err);
			});

		return () => controller.abort();
	});

	let standings = $derived(season ? raceStandingsAt(season.hosts, viewedWeek) : []);
	// the last week anyone has a graded pick in, up to the one being looked at
	let raceWeek = $derived(Math.max(0, ...standings.map((host) => host.current.week)));
	let finish = $derived(raceFinishPoints(standings[0]?.points ?? 0, raceWeek));

	type Dot = RaceWeek & {
		// 0 at the start line, 1 at the finish line
		x: number;
		// 0 at the start, 1 at week 18 - see raceLaneHeights
		y: number;
	};

	let lanes = $derived(
		standings.map((host) => {
			const weeks = host.weeks.filter((entry) => entry.week <= viewedWeek);
			const heights = raceLaneHeights(weeks);
			const dots: Dot[] = weeks.map((entry, i) => ({
				...entry,
				x: entry.points / finish,
				y: heights[i]
			}));
			const head = dots[dots.length - 1];
			// the line starts at the gate, then takes a step up the lane each week
			const trail = ['0,1', ...dots.map((dot) => `${dot.x},${1 - dot.y}`)].join(' ');

			return { ...host, dots, head, trail };
		})
	);

	// wins scale under the track. The finish line gets its own label, so ticks too close to it are
	// dropped. Phones only label every other tick
	let ticks = $derived.by(() => {
		const step = finish > 12 ? 5 : finish > 5 ? 2 : 1;
		const values: number[] = [];
		for (let value = 0; value < finish * 0.92; value += step) values.push(value);
		return values;
	});

	const formatRecord = (record: WinLossPush) => `${record.wins}–${record.losses}–${record.pushes}`;
	const formatPoints = (points: number) => String(Math.round(points * 10) / 10);
	const pct = (fraction: number) => `${fraction * 100}%`;

	// the horses wait in the gate until the board has been scrolled into view, then run out to their
	// spots. Moving to another week sends them straight from where they are. A new season draws a new
	// board, so they go back to the gate
	let board: HTMLElement | undefined = $state();
	let leftGate = $state(false);
	$effect(() => {
		if (!board) {
			leftGate = false;
			return;
		}

		const observer = new IntersectionObserver(
			([entry]) => {
				// all of it in view - or, for a board taller than the window, the window filled with it
				const viewportHeight = entry.rootBounds?.height ?? window.innerHeight;
				const seeable = Math.min(entry.boundingClientRect.height, viewportHeight);
				if (entry.intersectionRect.height >= seeable * 0.9) {
					observer.disconnect();
					leftGate = true;
				}
			},
			// checked every 2% of the board coming into view
			{ threshold: Array.from({ length: 51 }, (_, i) => i / 50) }
		);
		observer.observe(board);

		return () => observer.disconnect();
	});

	// which runners are mid-transition, so they gallop on the way and stand still once they get there
	let running: Record<string, boolean> = $state({});

	// how far across horse-*.svg (400x240) the horse's nose is. How far down it is lives in the --nose-y
	// css variable, because the plot's insets need it too
	const NOSE_X = 0.905;

	// a horse is --horse-w wide and 0.6 of that tall, with its nose on the newest dot. A host without a
	// horse runs as their avatar, a circle --horse-h across with its "nose" in the middle of its right edge
	function runnerStyle(dot: Dot | undefined, hasHorse: boolean, lane: number) {
		const x = leftGate && dot ? dot.x : 0;
		const y = leftGate && dot ? dot.y : 0;
		const width = hasHorse ? 'var(--horse-w)' : 'var(--horse-h)';
		const noseX = hasHorse ? NOSE_X : 1;
		const noseY = hasHorse ? 'var(--nose-y)' : '0.5';

		return [
			`width: ${width}`,
			`height: var(--horse-h)`,
			`left: calc(${pct(x)} - ${width} * ${noseX})`,
			`top: calc(${pct(1 - y)} - var(--horse-h) * ${noseY})`,
			`transition-delay: ${lane * 80}ms`
		].join('; ');
	}

	// the trail is drawn in behind the horse: it's cut off just past the nose, and that edge moves on
	// the same timing as the horse
	function trailStyle(dot: Dot | undefined, lane: number) {
		const x = leftGate && dot ? dot.x : 0;
		return [
			`clip-path: inset(-1rem calc(${pct(1 - x)} - 0.5rem) -1rem -1rem)`,
			`transition-delay: ${lane * 80}ms`
		].join('; ');
	}

	// the hovered (or keyboard-picked) week in one lane
	let active: { person: string; week: number } | null = $state(null);

	function nearestDot(event: PointerEvent, person: string, dots: Dot[]) {
		const plot = (event.currentTarget as HTMLElement).querySelector('[data-plot]');
		if (!plot || dots.length === 0) return;

		const rect = plot.getBoundingClientRect();
		let nearest = dots[0];
		let nearestDistance = Infinity;
		for (const dot of dots) {
			const dx = rect.left + dot.x * rect.width - event.clientX;
			const dy = rect.bottom - dot.y * rect.height - event.clientY;
			const distance = dx * dx + dy * dy;
			if (distance < nearestDistance) {
				nearest = dot;
				nearestDistance = distance;
			}
		}
		// only on a change of week - every new object would redraw every lane
		if (active?.person !== person || active.week !== nearest.week) {
			active = { person, week: nearest.week };
		}
	}

	function stepWeeks(event: KeyboardEvent, person: string, dots: Dot[]) {
		const current = dots.findIndex((dot) => active?.person === person && dot.week === active.week);
		const from = current === -1 ? dots.length - 1 : current;

		let to: number;
		if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') to = Math.max(from - 1, 0);
		else if (event.key === 'ArrowRight' || event.key === 'ArrowUp')
			to = Math.min(from + 1, dots.length - 1);
		else if (event.key === 'Home') to = 0;
		else if (event.key === 'End') to = dots.length - 1;
		else return;

		event.preventDefault();
		active = { person, week: dots[to].week };
	}

	const activeDot = (person: string, dots: Dot[]) =>
		active?.person === person ? dots.find((dot) => dot.week === active?.week) : undefined;
</script>

{#if lanes.length > 0}
	<section
		bind:this={board}
		class="race w-full max-w-6xl md:col-span-3 rounded-lg border border-[#c9a646]/40 bg-[#1c1a17] text-[#f3efe7] shadow-lg px-3 py-4 sm:px-6 sm:py-5"
		aria-label="Season race"
	>
		<div class="flex items-start justify-between gap-4">
			<div>
				<p class="text-[10px] sm:text-[11px] font-semibold tracking-[0.2em] text-[#e8c35a]">
					PARDON MY PICKS / {raceYear} STANDINGS
				</p>
				<h2 class="font-header text-2xl sm:text-4xl font-semibold leading-tight">
					{raceYear === 2024 ? '4 Weddings and a Funeral' : 'Race to the Bottom'}
				</h2>
			</div>
			<p
				class="shrink-0 rounded-md border border-[#e8c35a]/70 bg-[#e8c35a]/10 px-3 py-1.5 sm:px-5 sm:py-2 text-xs sm:text-base font-semibold tracking-[0.15em] text-[#e8c35a]"
			>
				WEEK {raceWeek}
			</p>
		</div>

		<div class="mt-4 border-t border-white/10 pt-3">
			<!-- column headings -->
			<div
				class="race-grid items-end pb-2 text-[10px] sm:text-[11px] font-semibold tracking-[0.15em] text-[#a39d92]"
			>
				<span class="hidden sm:block"></span>
				<span>RACER</span>
				<span class="track relative h-4">
					<span class="plot-x absolute inset-y-0">
						<span class="absolute -translate-x-1/2">START</span>
					</span>
					<span class="absolute right-0 whitespace-nowrap text-[#e8c35a]"
						>FINISH<span class="ml-[0.5em] hidden sm:inline">· WEEK {RACE_FINISH_WEEK}</span></span
					>
				</span>
				<span class="text-center">WINS</span>
			</div>

			<ol class="flex flex-col gap-1.5">
				{#each lanes as lane, i (lane.person)}
					{@const leader = lane.rank === 1}
					{@const hovered = activeDot(lane.person, lane.dots)}
					<li
						class={`race-grid relative items-center rounded-md border ${
							leader ? 'border-[#e8c35a]/50 bg-[#2c2719]' : 'border-white/5 bg-[#24211d]'
						} ${hovered ? 'z-20' : 'z-0'}`}
					>
						<span
							class={`hidden sm:block pl-3 text-xs font-semibold ${leader ? 'text-[#e8c35a]' : 'text-[#a39d92]'}`}
						>
							{String(lane.rank).padStart(2, '0')}
						</span>

						<a href={lane.href} class="group flex items-center gap-2 sm:gap-3 min-w-0 pl-2 sm:pl-0">
							<img
								src={lane.avatar}
								alt=""
								class="hidden sm:block h-9 w-9 shrink-0 rounded-full object-cover"
								style={`box-shadow: 0 0 0 2px ${lane.color}`}
							/>
							<span class="min-w-0">
								<span
									class="block truncate font-header text-sm sm:text-lg leading-tight group-hover:underline"
									>{lane.displayName}</span
								>
								<span class="block text-[10px] sm:text-xs text-[#a39d92]"
									>{formatRecord(lane.record)}</span
								>
							</span>
						</a>

						<!-- the track: wins across, weeks climbing the lane -->
						<div
							class="track relative h-16 sm:h-24 cursor-crosshair outline-none focus-visible:ring-2 focus-visible:ring-[#e8c35a] rounded-sm"
							role="slider"
							tabindex="0"
							aria-label={`${lane.displayName}'s season, week by week`}
							aria-valuemin={lane.dots[0]?.week ?? 0}
							aria-valuemax={lane.head?.week ?? 0}
							aria-valuenow={(hovered ?? lane.head)?.week ?? 0}
							aria-valuetext={hovered
								? `Week ${hovered.week}: ${formatRecord(hovered.record)}`
								: `Through week ${lane.head?.week}: ${formatRecord(lane.record)}`}
							onpointermove={(event) => nearestDot(event, lane.person, lane.dots)}
							onpointerdown={(event) => nearestDot(event, lane.person, lane.dots)}
							onpointerleave={() => (active = null)}
							onfocus={() => lane.head && (active = { person: lane.person, week: lane.head.week })}
							onblur={() => (active = null)}
							onkeydown={(event) => stepWeeks(event, lane.person, lane.dots)}
						>
							<!-- gridlines at the wins ticks, the start line and the checkered finish -->
							<div class="plot-x absolute inset-y-0" aria-hidden="true">
								{#each ticks as tick}
									<span
										class="absolute inset-y-0 w-px bg-white/[0.06]"
										style={`left: ${pct(tick / finish)}`}
									></span>
								{/each}
								<span class="absolute inset-y-0 left-0 w-px bg-white/20"></span>
							</div>
							<span class="finish absolute inset-y-0 right-0 w-2 sm:w-3" aria-hidden="true"></span>

							<div class="plot absolute" data-plot aria-hidden="true">
								<div
									class="absolute inset-0 transition-[clip-path] duration-[1100ms] ease-[cubic-bezier(0.3,0.7,0.4,1)] motion-reduce:transition-none"
									style={trailStyle(lane.head, i)}
								>
									<svg
										class="absolute inset-0 h-full w-full overflow-visible"
										viewBox="0 0 1 1"
										preserveAspectRatio="none"
									>
										<polyline
											points={lane.trail}
											fill="none"
											stroke={lane.color}
											stroke-width="2"
											stroke-linejoin="round"
											stroke-linecap="round"
											vector-effect="non-scaling-stroke"
											opacity="0.85"
										/>
									</svg>
									{#each lane.dots as dot (dot.week)}
										<span
											class="absolute h-1 w-1 sm:h-[7px] sm:w-[7px] -translate-x-1/2 translate-y-1/2 rounded-full ring-1 ring-[#1c1a17]"
											style={`left: ${pct(dot.x)}; bottom: ${pct(dot.y)}; background: ${lane.color}`}
										></span>
									{/each}
								</div>

								<div
									class={`runner pointer-events-none absolute transition-[left,top] duration-[1100ms] ease-[cubic-bezier(0.3,0.7,0.4,1)] motion-reduce:transition-none ${
										running[lane.person] ? 'running' : ''
									}`}
									style={runnerStyle(lane.head, lane.horse !== null, i)}
									ontransitionrun={() => (running[lane.person] = true)}
									ontransitionend={() => (running[lane.person] = false)}
									ontransitioncancel={() => (running[lane.person] = false)}
								>
									{#if lane.horse}
										<img
											src={lane.horse}
											alt=""
											class="runner-img h-full w-full"
											draggable="false"
										/>
									{:else}
										<img
											src={lane.avatar}
											alt=""
											class="runner-img h-full w-full rounded-full object-cover"
											style={`box-shadow: 0 0 0 2px ${lane.color}`}
											draggable="false"
										/>
									{/if}
								</div>

								{#if hovered}
									<!-- drawn above the horse, so a week under it still shows -->
									<span
										class="pointer-events-none absolute h-3 w-3 -translate-x-1/2 translate-y-1/2 rounded-full border-2 border-[#f3efe7]"
										style={`left: ${pct(hovered.x)}; bottom: ${pct(hovered.y)}; background: ${lane.color}`}
									></span>
									<span
										class={`pointer-events-none absolute z-10 whitespace-nowrap rounded-md border border-white/15 bg-black/90 px-2.5 py-1.5 text-center shadow-lg ${
											hovered.x > 0.75
												? '-translate-x-full'
												: hovered.x < 0.2
													? ''
													: '-translate-x-1/2'
										}`}
										style={`left: ${pct(hovered.x)}; ${
											hovered.y > 0.5
												? `top: calc(${pct(1 - hovered.y)} + 0.6rem)`
												: `bottom: calc(${pct(hovered.y)} + 0.6rem)`
										}`}
									>
										<span class="block text-[10px] font-semibold tracking-[0.15em] text-[#e8c35a]">
											{lane.displayName.toUpperCase()} · WEEK {hovered.week}
										</span>
										<span class="block text-sm font-semibold">{formatRecord(hovered.record)}</span>
									</span>
								{/if}
							</div>
						</div>

						<span class="flex justify-center pr-2 sm:pr-3">
							<span
								class={`min-w-[2.5rem] sm:min-w-[4.5rem] rounded-md px-2 py-1 sm:py-1.5 text-center font-header text-sm sm:text-xl font-semibold ${
									leader ? 'bg-[#e8c35a] text-[#1c1a17]' : 'border border-white/10 bg-[#2f2c27]'
								}`}
							>
								{formatPoints(lane.points)}
							</span>
						</span>
					</li>
				{/each}
			</ol>

			<!-- wins scale -->
			<div
				class="race-grid pt-2 text-[10px] sm:text-[11px] font-semibold tracking-[0.15em] text-[#a39d92]"
				aria-hidden="true"
			>
				<span class="hidden sm:block"></span>
				<span>WINS SCALE</span>
				<span class="track relative h-4">
					<span class="plot-x absolute inset-y-0">
						{#each ticks as tick, t}
							<span
								class={`absolute -translate-x-1/2 ${t % 2 === 1 ? 'hidden sm:block' : ''}`}
								style={`left: ${pct(tick / finish)}`}
							>
								{tick}
							</span>
						{/each}
						<span class="absolute left-full -translate-x-1/2 text-[#e8c35a]">
							{formatPoints(finish)}
						</span>
					</span>
				</span>
				<span></span>
			</div>
		</div>

		<div
			class="mt-3 flex flex-wrap justify-between gap-x-6 gap-y-1 border-t border-white/10 pt-3 text-[10px] sm:text-[11px] font-semibold tracking-[0.15em] text-[#a39d92]"
		>
			<p>WIN = 1 · TIE = 0.5 · EACH DOT IS A WEEK, CLIMBING TO WEEK {RACE_FINISH_WEEK}</p>
			<p>FINISH = THE LEADER'S PACE · RECORDS SHOWN AS W–L–T</p>
		</div>
	</section>
{/if}

<style>
	.race {
		--horse-w: 3rem;
		--horse-h: calc(var(--horse-w) * 0.6);
		/* how far down horse-*.svg the horse's nose is */
		--nose-y: 0.43;
		--finish-w: 0.5rem;
	}
	@media (min-width: 640px) {
		.race {
			--horse-w: 5.5rem;
			--finish-w: 0.75rem;
		}
	}

	/* rank | racer | track | wins */
	.race-grid {
		display: grid;
		grid-template-columns: 4.5rem minmax(0, 1fr) 2.75rem;
		column-gap: 0.5rem;
	}
	@media (min-width: 640px) {
		.race-grid {
			grid-template-columns: 2.5rem 9rem minmax(0, 1fr) 5.5rem;
			column-gap: 0.75rem;
		}
	}

	/* the plotting area: the starting gate is one horse wide, the finish strip sits after it */
	.track .plot,
	.track .plot-x {
		left: var(--horse-w);
		right: var(--finish-w);
	}

	/* the weeks only climb as far as a horse's nose can reach without leaving the lane, so the nose
	   is always on the newest dot */
	.track .plot {
		top: calc(var(--horse-h) * var(--nose-y));
		bottom: calc(var(--horse-h) * (1 - var(--nose-y)));
	}

	.finish {
		background: repeating-conic-gradient(#e8e2d4 0 25%, #1c1a17 0 50%) 0 0 / 6px 6px;
		opacity: 0.55;
	}

	.runner-img {
		transform-origin: 60% 85%;
	}
	.running .runner-img {
		animation: gallop 0.32s linear infinite;
	}
	@keyframes gallop {
		0%,
		50%,
		100% {
			transform: translateY(0) rotate(0deg);
		}
		25% {
			transform: translateY(-3px) rotate(-3deg);
		}
		75% {
			transform: translateY(-1px) rotate(2deg);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.running .runner-img {
			animation: none;
		}
	}
</style>
