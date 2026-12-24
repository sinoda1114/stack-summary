// ACCESS_* はダッシュボード var。wrangler.jsonc の vars に置くと deploy で上書きされるので、型だけここで足す。
interface Env {
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
}

declare namespace Cloudflare {
  interface Env {
    ACCESS_TEAM_DOMAIN: string;
    ACCESS_AUD: string;
  }
}
