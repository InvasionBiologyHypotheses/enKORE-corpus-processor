<script lang="ts">
  import { page } from "$app/state";
  import { getRecord, type RecordDetail } from "../../../lib/api";

  let record = $state<RecordDetail | null>(null);
  let error = $state("");

  $effect(() => {
    record = null;
    error = "";
    getRecord(fetch, page.params.qid ?? "").then((r) => (record = r)).catch((e) => (error = String(e)));
  });
</script>

<p><a href="/records">← Records</a></p>
{#if error}
  <p role="alert">Could not load the record: {error}</p>
{:else if !record}
  <p>Loading…</p>
{:else}
  <h1>{record.identifier}</h1>
  <p>
    {record.state === "live" ? "Has content" : "Deleted (tombstone)"}, changed {record.datestamp}.
    <a href="https://www.wikidata.org/wiki/{record.qid}">{record.qid} on Wikidata</a>
  </p>
  {#if record.xml}
    <pre>{record.xml}</pre>
  {:else}
    <p>A deleted record has no metadata. Harvesters see it as deleted.</p>
  {/if}
{/if}
