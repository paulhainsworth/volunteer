<script>
  /** Sends old links to the retired Teams page to the page that manages teams now. */
  import { onMount } from 'svelte';
  import { replace } from 'svelte-spa-router';
  import { auth } from '../../lib/stores/auth';

  onMount(async () => {
    const { isAdmin } = await auth.ensureAdminRouteReady();
    replace(isAdmin ? '/admin/roles' : '/leader');
  });
</script>
