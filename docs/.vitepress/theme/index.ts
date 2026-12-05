import DefaultTheme from 'vitepress/theme';
import Layout from './Layout.vue';
import GitHubReleases from './GitHubReleases.vue';
import type { Theme } from 'vitepress';
import './custom.css';

export default {
  extends: DefaultTheme,
  Layout,
  enhanceApp({ app }) {
    app.component('GitHubReleases', GitHubReleases);
  },
} satisfies Theme;
