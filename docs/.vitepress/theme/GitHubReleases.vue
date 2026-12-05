<script setup lang="ts">
import MarkdownIt from 'markdown-it';
import { inBrowser, useData } from 'vitepress';
import { computed, onMounted, ref } from 'vue';

type Release = {
  id: number;
  name: string | null;
  tag_name: string;
  html_url: string;
  published_at: string | null;
  prerelease: boolean;
  draft: boolean;
  body: string | null;
};

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: false,
  typographer: false,
});

const defaultLinkOpen =
  md.renderer.rules.link_open ||
  ((tokens, idx, options, _env, self) => {
    return self.renderToken(tokens, idx, options);
  });

md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  const targetIndex = token.attrIndex('target');
  if (targetIndex < 0) {
    token.attrPush(['target', '_blank']);
  } else if (token.attrs) {
    token.attrs[targetIndex][1] = '_blank';
  }
  const relIndex = token.attrIndex('rel');
  if (relIndex < 0) {
    token.attrPush(['rel', 'noreferrer noopener']);
  } else if (token.attrs) {
    token.attrs[relIndex][1] = 'noreferrer noopener';
  }
  return defaultLinkOpen(tokens, idx, options, env, self);
};

const renderBody = (body: string | null) => {
  if (!body || !body.trim()) {
    return '';
  }
  return md.render(body.trim());
};

type CachePayload = {
  fetchedAt: number;
  releases: Release[];
};

const API_URL = 'https://api.github.com/repos/aomex/aomex/releases?per_page=20';
const CACHE_KEY = 'aomex-docs-github-releases';
const CACHE_TTL_MS = 15 * 60 * 1000;

const { lang } = useData();

const loading = ref(true);
const error = ref(false);
const releases = ref<Release[]>([]);

const copy = computed(() => {
  const l = lang.value;
  if (l.startsWith('zh-TW') || l === 'zh-Hant') {
    return {
      loading: '正在載入 GitHub Releases…',
      error: '暫時無法從 GitHub 取得發行說明，請稍後再試或前往倉庫查看。',
      empty: '目前沒有公開的 Release。',
      openGithub: '在 GitHub 上查看',
      prerelease: '預發布',
      retry: '重試',
    };
  }
  if (l.startsWith('zh')) {
    return {
      loading: '正在加载 GitHub Releases…',
      error: '暂时无法从 GitHub 获取发行说明，请稍后重试或前往仓库查看。',
      empty: '目前没有公开的 Release。',
      openGithub: '在 GitHub 上查看',
      prerelease: '预发布',
      retry: '重试',
    };
  }
  if (l.startsWith('ja')) {
    return {
      loading: 'GitHub Releases を読み込み中…',
      error:
        'GitHub からリリース情報を取得できません。しばらくして再試行するか、リポジトリを確認してください。',
      empty: '公開されている Release はありません。',
      openGithub: 'GitHub で見る',
      prerelease: 'プレリリース',
      retry: '再試行',
    };
  }
  if (l.startsWith('ru')) {
    return {
      loading: 'Загрузка GitHub Releases…',
      error:
        'Не удалось получить релизы с GitHub. Попробуйте позже или откройте репозиторий.',
      empty: 'Публичных релизов пока нет.',
      openGithub: 'Открыть на GitHub',
      prerelease: 'pre-release',
      retry: 'Повторить',
    };
  }
  return {
    loading: 'Loading GitHub Releases…',
    error:
      'Could not load releases from GitHub. Try again later or open the repository.',
    empty: 'No public releases yet.',
    openGithub: 'View on GitHub',
    prerelease: 'Pre-release',
    retry: 'Retry',
  };
});

const readCache = (): Release[] | null => {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) {
      return null;
    }
    const data = JSON.parse(raw) as CachePayload;
    if (
      !data ||
      typeof data.fetchedAt !== 'number' ||
      !Array.isArray(data.releases)
    ) {
      return null;
    }
    if (Date.now() - data.fetchedAt > CACHE_TTL_MS) {
      return null;
    }
    return data.releases;
  } catch {
    return null;
  }
};

const writeCache = (list: Release[]) => {
  try {
    const payload: CachePayload = {
      fetchedAt: Date.now(),
      releases: list,
    };
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(payload));
  } catch {
    // ignore quota / private mode
  }
};

const formatDate = (iso: string | null) => {
  if (!iso) {
    return '';
  }
  try {
    return new Intl.DateTimeFormat(lang.value || 'en', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
};

const titleOf = (release: Release) => {
  const name = release.name?.trim();
  if (name) {
    return name;
  }
  return release.tag_name;
};

const fetchReleases = async (force = false) => {
  loading.value = true;
  error.value = false;

  if (!force) {
    const cached = readCache();
    if (cached) {
      releases.value = cached;
      loading.value = false;
      return;
    }
  }

  try {
    const res = await fetch(API_URL, {
      headers: {
        Accept: 'application/vnd.github+json',
      },
    });
    if (!res.ok) {
      error.value = true;
      loading.value = false;
      return;
    }
    const data = (await res.json()) as Release[];
    const list = data.filter((item) => {
      return !item.draft;
    });
    releases.value = list;
    writeCache(list);
  } catch {
    error.value = true;
  } finally {
    loading.value = false;
  }
};

onMounted(() => {
  if (inBrowser) {
    void fetchReleases();
  }
});
</script>

<template>
  <div class="aomex-releases">
    <p v-if="loading" class="aomex-releases__status">{{ copy.loading }}</p>

    <div v-else-if="error" class="aomex-releases__status aomex-releases__error">
      <p>{{ copy.error }}</p>
      <p>
        <a
          href="https://github.com/aomex/aomex/releases"
          target="_blank"
          rel="noreferrer"
        >
          {{ copy.openGithub }}
        </a>
        ·
        <button
          type="button"
          class="aomex-releases__retry"
          @click="fetchReleases(true)"
        >
          {{ copy.retry }}
        </button>
      </p>
    </div>

    <p v-else-if="releases.length === 0" class="aomex-releases__status">
      {{ copy.empty }}
    </p>

    <article
      v-for="release in releases"
      :key="release.id"
      class="aomex-releases__item"
    >
      <header class="aomex-releases__header">
        <h2 class="aomex-releases__title">
          <a :href="release.html_url" target="_blank" rel="noreferrer">
            {{ titleOf(release) }}
          </a>
          <span v-if="release.prerelease" class="aomex-releases__badge">
            {{ copy.prerelease }}
          </span>
        </h2>
        <p class="aomex-releases__meta">
          <code>{{ release.tag_name }}</code>
          <span v-if="release.published_at"
            >· {{ formatDate(release.published_at) }}</span
          >
        </p>
      </header>
      <div
        v-if="release.body"
        class="aomex-releases__body vp-doc"
        v-html="renderBody(release.body)"
      />
      <p v-else class="aomex-releases__no-body">
        <a :href="release.html_url" target="_blank" rel="noreferrer">
          {{ copy.openGithub }}
        </a>
      </p>
    </article>
  </div>
</template>
