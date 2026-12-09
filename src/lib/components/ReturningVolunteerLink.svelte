<script>
  export let roleId;
</script>

<p>
  Volunteered before?
  <a href="#/auth/login?signup_role={roleId}">Sign in to use your saved details</a>
</p>

<style>
  p {
    margin: 0 0 0.75rem;
    color: var(--text-secondary);
  }

  a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: var(--primary-color);
    font-weight: 600;
    text-decoration: underline;
  }

  @media (hover: hover) and (pointer: fine) {
    a:hover {
      color: var(--link-hover);
    }
  }
</style>
