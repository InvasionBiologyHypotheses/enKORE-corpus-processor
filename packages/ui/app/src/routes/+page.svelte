<script lang="ts">
  import { formatStamp, getStatus, type Status } from "../lib/api";

  let status = $state<Status | null>(null);
  let error = $state("");

  $effect(() => {
    getStatus(fetch).then((s) => (status = s)).catch((e) => (error = String(e)));
  });
</script>

<h1>Overview</h1>
{#if error}
  <p role="alert">Could not load the status: {error}</p>
{:else if !status}
  <p>Loading…</p>
{:else}
  <p>{status.repositoryName}</p>
  <table>
    <tbody>
      <tr><th>Records</th><td>{status.records.total}</td></tr>
      <tr><th>With content</th><td><a href="/records?state=live">{status.records.live}</a></td></tr>
      <tr><th>Deleted (tombstones)</th><td><a href="/records?state=deleted">{status.records.deleted}</a></td></tr>
      <tr><th>Oldest change</th><td>{formatStamp(status.earliest)}</td></tr>
      <tr><th>Latest change</th><td>{formatStamp(status.latest)}</td></tr>
    </tbody>
  </table>
{/if}
