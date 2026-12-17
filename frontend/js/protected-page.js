/* Auth guard loaded before private page scripts. */
(function () {
  if (!window.EduForgeAuth) return;
  window.EduForgeAuth.protectPage().catch(() => {
    window.location.replace('login.html?reason=session-unavailable');
  });
})();
