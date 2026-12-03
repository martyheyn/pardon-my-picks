<script lang="ts">
	import { enhance } from '$app/forms';
	import { fade, fly } from 'svelte/transition';
	import { linear, quadInOut } from 'svelte/easing';
	import type { ActionData, PageData } from './$types';
	import AlertFlash from '$lib/components/alert.svelte';
	import { nflTeams } from '$lib/utils/matching-format';
	import type { Writable } from 'svelte/store';
	import type { Alert } from '$lib/utils/types';
	import { getContext } from 'svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const alert: Writable<Alert> = getContext('alert');

	$effect(() => {
		if (form) {
			alert.set({
				text: form.message,
				alertType: form.success ? 'success' : 'error'
			});
		}
	});

	const personas = ['Big Cat', 'PFT', 'Memes', 'Hank', 'Max', 'Zach'];

	// the Thanksgiving pick can be a spread or a total, so its row picks which - and only asks for
	// over/under when it's a total
	let thanksgivingBetType: Record<string, 'spreads' | 'totals'> = $state(
		Object.fromEntries(personas.map((person) => [person, 'spreads']))
	);
</script>

<div
	class=""
	in:fade={{ duration: 400, easing: quadInOut, delay: 200 }}
	out:fade={{ duration: 150, easing: linear }}
>
	<div
		class="flex text-3xl pb-2 border-b border-b-black border-opacity-10 dark:border-white dark:border-opacity-100 max-w-6xl"
	>
		<h1 class="font-header text-2xl sm:text-3xl">Place this weeks picks here</h1>
	</div>

	{#if data.isThanksgivingWeek}
		<p class="mt-2 text-sm">
			Thanksgiving week: each host's third pick goes in the Thanksgiving row, on a Thursday game.
		</p>
	{/if}

	<!-- relative, so it stays under whatever the admin segment is -->
	<a href="x-post" class="block mt-2 w-fit text-sm underline">
		Set up this week's X post (fade or stat) →
	</a>

	<div class="my-4 max-w-6xl" transition:fly={{ x: -50, duration: 300, delay: 50 }}>
		<AlertFlash />
	</div>

	<form method="POST" action="?/addPicks" use:enhance class="flex flex-col gap-y-8 justify-center">
		<div class="flex gap-x-4">
			<label for="commenceTimeFrom">commenceTimeFrom</label>
			<input
				class="text-black/60"
				type="date"
				name="commenceTimeFrom"
				id="commenceTimeFrom"
				value={data.weekDates.start}
			/>
		</div>

		<div class="flex gap-x-4">
			<label for="commenceTimeTo">commenceTimeTo</label>
			<input
				class="text-black/60"
				type="date"
				name="commenceTimeTo"
				id="commenceTimeTo"
				value={data.weekDates.end}
			/>
		</div>
		{#each personas as person}
			<div class="flex flex-col gap-y-4 justify-center-center">
				<h1 class="text-3xl font-bold">{person}</h1>

				<div class="flex flex-col gap-y-4">
					<input type="hidden" name="person" value={person} />
					<div class="flex flex-row gap-x-4 items-center">
						<p>Spread:</p>
						<input type="hidden" name="betType" value="spreads" />
						<input type="hidden" name="specialBet" value="" />
						<label for="team-name" class="block text-sm font-semibold text-gray-800 flex-1">
							<select
								name="teamName"
								id="team-name-select"
								class="py-2 w-full text-black bg-[#fcfeff]! indent-2 border focus:outline-none focus:border-blue-300 rounded-md transition duration-150 ease-in-out"
							>
								<option value="">--Choose Team--</option>
								{#each nflTeams as team}
									<option value={team}>{team}</option>
								{/each}
							</select>
						</label>
						<input type="hidden" name="overUnder" value={null} />
						<label for="points" class="block text-sm font-semibold text-gray-800 flex-1">
							<input
								id="points"
								name="points"
								type="text"
								placeholder="Points"
								class="py-2 w-full text-black bg-[#fcfeff]! indent-2 border focus:outline-none focus:border-blue-300 rounded-md transition duration-150 ease-in-out"
							/>
						</label>
					</div>

					<div class="flex flex-row gap-x-4 items-center">
						<input type="hidden" name="person" value={person} />
						<p>Total:</p>
						<input type="hidden" name="betType" value="totals" />
						<input type="hidden" name="specialBet" value="" />
						<label for="team-name" class="block text-sm font-semibold text-gray-800 flex-1">
							<select
								name="teamName"
								id="team-name-select"
								class="py-2 w-full text-black bg-[#fcfeff]! indent-2 border focus:outline-none focus:border-blue-300 rounded-md transition duration-150 ease-in-out"
							>
								<option value="">--Choose Team--</option>
								{#each nflTeams as team}
									<option value={team}>{team}</option>
								{/each}
							</select>
						</label>
						<label for="over-under" class="block text-sm font-semibold text-gray-800 flex-1">
							<select
								name="overUnder"
								id="over-under-select"
								class="py-2 w-full text-black bg-[#fcfeff]! indent-2 border focus:outline-none focus:border-blue-300 rounded-md transition duration-150 ease-in-out"
							>
								<option value="">--Over / Under--</option>
								<option value="under">Under</option>
								<option value="over">Over</option>
							</select>
						</label>
						<label for="points" class="block text-sm font-semibold text-gray-800 flex-1">
							<input
								id="points"
								name="points"
								type="text"
								placeholder="Points"
								class="py-2 w-full text-black bg-[#fcfeff]! indent-2 border focus:outline-none focus:border-blue-300 rounded-md transition duration-150 ease-in-out"
							/>
						</label>
					</div>

					{#if data.isThanksgivingWeek}
						<div class="flex flex-row gap-x-4 items-center">
							<input type="hidden" name="person" value={person} />
							<input type="hidden" name="specialBet" value="thanksgiving" />
							<p>Thanksgiving:</p>
							<label class="block text-sm font-semibold text-gray-800 flex-1">
								<select
									name="betType"
									bind:value={thanksgivingBetType[person]}
									class="py-2 w-full text-black bg-[#fcfeff]! indent-2 border focus:outline-none focus:border-blue-300 rounded-md transition duration-150 ease-in-out"
								>
									<option value="spreads">Spread</option>
									<option value="totals">Total</option>
								</select>
							</label>
							<label class="block text-sm font-semibold text-gray-800 flex-1">
								<select
									name="teamName"
									class="py-2 w-full text-black bg-[#fcfeff]! indent-2 border focus:outline-none focus:border-blue-300 rounded-md transition duration-150 ease-in-out"
								>
									<option value="">--Choose Team--</option>
									{#each nflTeams as team}
										<option value={team}>{team}</option>
									{/each}
								</select>
							</label>
							{#if thanksgivingBetType[person] === 'totals'}
								<label class="block text-sm font-semibold text-gray-800 flex-1">
									<select
										name="overUnder"
										class="py-2 w-full text-black bg-[#fcfeff]! indent-2 border focus:outline-none focus:border-blue-300 rounded-md transition duration-150 ease-in-out"
									>
										<option value="">--Over / Under--</option>
										<option value="under">Under</option>
										<option value="over">Over</option>
									</select>
								</label>
							{:else}
								<input type="hidden" name="overUnder" value="" />
							{/if}
							<label class="block text-sm font-semibold text-gray-800 flex-1">
								<input
									name="points"
									type="text"
									placeholder="Points"
									class="py-2 w-full text-black bg-[#fcfeff]! indent-2 border focus:outline-none focus:border-blue-300 rounded-md transition duration-150 ease-in-out"
								/>
							</label>
						</div>
					{/if}
				</div>
			</div>

			<div class="w-full h-[1px] bg-white/20"></div>
		{/each}

		<button
			class="w-fit px-4 py-1.5 rounded-md bg-lightRed hover:bg-lightRedHover dark:bg-darkRed dark:hover:bg-darkRedHover text-white transition-all duration-300 ease-in-out"
			type="submit"
		>
			Submit
		</button>
	</form>
</div>
