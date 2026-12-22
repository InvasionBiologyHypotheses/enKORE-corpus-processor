<script lang="ts">
  let { children } = $props();

  $effect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
</script>

<header>
  <a class="brand" href="/">HiK Processor</a>
  <nav>
    <a href="/">Overview</a>
    <a href="/records">Records</a>
  </nav>
</header>
<main>{@render children()}</main>

<style>
  :global(body) { margin: 0; font-family: system-ui, sans-serif; color: #1c1c1c; background: #fff; line-height: 1.45; }
  :global(a) { color: #1d6b4f; }
  :global(table) { border-collapse: collapse; width: 100%; }
  :global(th), :global(td) { text-align: left; padding: 0.4rem 0.6rem; border-bottom: 1px solid #ddd; }
  :global(pre) { overflow: auto; background: #f5f5f2; padding: 0.8rem; border-radius: 6px; }
  header { display: flex; gap: 1.5rem; align-items: baseline; padding: 0.7rem 1rem; background: #1d6b4f; }
  header a { color: #fff; text-decoration: none; }
  .brand { font-weight: 700; }
  nav { display: flex; gap: 1rem; }
  main { max-width: 56rem; margin: 0 auto; padding: 1rem; }
</style>
