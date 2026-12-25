document.documentElement.dataset.theme =
  localStorage.groveTheme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
