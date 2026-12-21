<script lang="ts">
  import { page } from "$app/state";
  import { getRecords, type RecordPage, type RecordState } from "../../lib/api";

  let stateFilter = $state<RecordState | "">((page.url.searchParams.get("state") as RecordState | null) ?? "");
  let q = $state(page.url.searchParams.get("q") ?? "");
  let result = $state<RecordPage | null>(null);
  let cursors = $state<string[]>([]); // `after` values of the pages already shown
  let error = $state("");

  async function load(after?: string) {
    error = "";
    try {
      result = await getRecords(fetch, { state: stateFilter || undefined, q, after, limit: 50 });
    } catch (e) {
      error = String(e);
    }
  }
  function search(event: Event) {
    event.preventDefault();
    cursors = [];
    load();
  }
  function more() {
    if (!result?.next) return;
    cursors = [...cursors, result.next];
    load(result.next);
  }
  function back() {
    cursors = cursors.slice(0, -1);
    load(cursors.at(-1));
  }

  $effect(() => { load(); });
</script>

<h1>Records</h1>
<form onsubmit={search}>
  <label>State
    <select bind:value={stateFilter}>
      <option value="">all</option>
      <option value="live">with content</option>
      <option value="deleted">deleted</option>
    </select>
  </label>
  <label>Q-id <input bind:value={q} placeholder="Q123" /></label>
  <button>Search</button>
</form>

{#if error}
  <p role="alert">Could not load the records: {error}</p>
{:else if !result}
  <p>Loading…</p>
{:else if result.records.length === 0}
  <p>No records match.</p>
{:else}
  <table>
    <thead><tr><th>Record</th><th>State</th><th>Changed</th></tr></thead>
    <tbody>
      {#each result.records as r (r.qid)}
        <tr>
          <td><a href="/records/{r.qid}">{r.identifier}</a></td>
          <td>{r.state === "live" ? "content" : "deleted"}</td>
          <td>{r.datestamp}</td>
        </tr>
      {/each}
    </tbody>
  </table>
  <p>
    <button onclick={back} disabled={cursors.length === 0}>Previous</button>
    <button onclick={more} disabled={!result.next}>Next</button>
  </p>
{/if}

<style>
  form { display: flex; gap: 1rem; flex-wrap: wrap; align-items: end; margin-bottom: 1rem; }
</style>
