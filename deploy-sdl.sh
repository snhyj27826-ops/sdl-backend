
#!/usr/bin/env bash

# SDL website deployment helpers for macOS Bash/Zsh.

# export SDL_VPS_HOST="${SDL_VPS_HOST:-root@169.58.109.107}"
export SDL_VPS_HOST="${SDL_VPS_HOST:-sdl-vps}"
export SDL_FRONTEND_DIR="${SDL_FRONTEND_DIR:-$HOME/Workspace/sdl-frontend}"
export SDL_BACKEND_DIR="${SDL_BACKEND_DIR:-$HOME/Workspace/sdl-backend}"
export SDL_NEWS_DIR="${SDL_NEWS_DIR:-$HOME/Workspace/sdl-news}"
export SDL_ADMIN_DIR="${SDL_ADMIN_DIR:-$HOME/Workspace/sdl-admin}"

SDL_FRONTEND_REMOTE="/var/www/html/frontend"
SDL_DEV_FRONTEND_REMOTE="/var/www/internal-dev.sdl.org.mk"
SDL_ADMIN_REMOTE="/var/www/sdl-admin"
SDL_BACKEND_REMOTE="/var/www/sdl-backend"
SDL_UPLOAD_REMOTE="/var/www/sdl/uploads"
SDL_ASSETS_REMOTE="/var/www/sdl/sdl-backend/assets"

sdl-vps() {
  ssh "$SDL_VPS_HOST"
}

sdl-status() {
  ssh "$SDL_VPS_HOST" \
    'systemctl status sdl-backend --no-pager; echo; systemctl status sdl-website --no-pager; echo; systemctl status nginx --no-pager'
}

sdl-logs() {
  ssh "$SDL_VPS_HOST" 'journalctl -u sdl-backend -u sdl-website -n 100 --no-pager'
}

sdl-logs-follow() {
  ssh "$SDL_VPS_HOST" 'journalctl -u sdl-backend -u sdl-website -f'
}

sdl-frontend-backup() {
  local stamp
  stamp="$(date +%Y-%m-%d-%H%M%S)"
  ssh "$SDL_VPS_HOST" \
    "cp -a '$SDL_FRONTEND_REMOTE' '${SDL_FRONTEND_REMOTE}.backup-${stamp}'" || return
  echo "Production frontend backup created."
}

sdl-dev-frontend-backup() {
  local stamp
  stamp="$(date +%Y-%m-%d-%H%M%S)"
  ssh "$SDL_VPS_HOST" \
    "test -d '$SDL_DEV_FRONTEND_REMOTE' || exit 1
     cp -a '$SDL_DEV_FRONTEND_REMOTE' '${SDL_DEV_FRONTEND_REMOTE}.backup-${stamp}'" || return
  echo "Dev frontend backup created."
}

# Tests run before every build; a failing test (or coverage below the
# thresholds in karma.conf.js / package.json) aborts the deploy.
sdl-test-frontend() {
  if [[ ! -d "$SDL_FRONTEND_DIR" ]]; then
    echo "Frontend project not found: $SDL_FRONTEND_DIR" >&2
    return 1
  fi

  echo "Running frontend tests..."
  (cd "$SDL_FRONTEND_DIR" && npm run test:ci) || {
    echo "Frontend tests failed. Deployment aborted." >&2
    return 1
  }
}

sdl-test-backend() {
  if [[ ! -d "$SDL_BACKEND_DIR" ]]; then
    echo "Backend project not found: $SDL_BACKEND_DIR" >&2
    return 1
  fi

  # Type-checks every file, including ones no test imports (such as
  # app.module.ts), before the slower test run.
  echo "Type-checking backend..."
  (cd "$SDL_BACKEND_DIR" && npm run typecheck) || {
    echo "Backend does not compile. Deployment aborted." >&2
    return 1
  }

  echo "Running backend tests..."
  (cd "$SDL_BACKEND_DIR" && npm run test:cov) || {
    echo "Backend tests failed. Deployment aborted." >&2
    return 1
  }
}

# Uploads a build folder with rsync --delete, so files dropped from the build
# are removed on the server too. Old Angular bundles (main-XXXXXXXX.js,
# chunk-*.js, styles-*.css, media/*) go quietly. Any other file that would be
# deleted may have been put there by hand (robots.txt, a verification file),
# so it is listed and needs a yes. Without it, nothing is uploaded.
#   sdl-sync-build <local dir/> <remote dir/>
sdl-sync-build() {
  local src="$1" dest="$2" deletions unexpected answer

  deletions="$(rsync -az --delete --dry-run --itemize-changes \
    "$src" "$SDL_VPS_HOST:$dest" | sed -n 's/^\*deleting  *//p')" || return

  unexpected="$(printf '%s\n' "$deletions" \
    | grep -vE '(^|/)[A-Za-z0-9_]+-[A-Za-z0-9_-]{8}\.(m?js|css)$|(^|/)media/|/$' \
    | grep -v '^$')"

  if [[ -n "$unexpected" ]]; then
    echo "These files are on the server but not in the new build:"
    printf '%s\n' "$unexpected" | sed 's/^/  /'
    printf 'Delete them? (a backup was made) [y/N] '
    read -r answer
    if [[ "$answer" != [yY] ]]; then
      echo "Nothing uploaded. Add them to the project, or answer y to delete them." >&2
      return 1
    fi
  fi

  rsync -az --delete "$src" "$SDL_VPS_HOST:$dest"
}

sdl-build-frontend() {
  if [[ ! -d "$SDL_FRONTEND_DIR" ]]; then
    echo "Frontend project not found: $SDL_FRONTEND_DIR" >&2
    return 1
  fi

  sdl-test-frontend || return

  echo "Building Angular frontend..."
  (cd "$SDL_FRONTEND_DIR" && npm run build) || return

  local file
  for file in browser/index.csr.html server/server.mjs; do
    if [[ ! -f "$SDL_FRONTEND_DIR/dist/frontend/$file" ]]; then
      echo "Build output not found: dist/frontend/$file" >&2
      return 1
    fi
  done
}

# Deploy to PRODUCTION: https://sdl.org.mk
sdl-deploy-frontend() {
  sdl-build-frontend || return
  sdl-frontend-backup || return

  echo "Uploading production frontend..."
  sdl-sync-build "$SDL_FRONTEND_DIR"/dist/frontend/ \
    "$SDL_FRONTEND_REMOTE/" || return

  ssh "$SDL_VPS_HOST" \
    "chown -R www-data:www-data '$SDL_FRONTEND_REMOTE'" || return

  # The page renderer (deploy/website/sdl-website.service) runs the new
  # server build after a restart.
  echo "Restarting the website renderer..."
  ssh "$SDL_VPS_HOST" \
    'systemctl restart sdl-website && sleep 2 && systemctl is-active sdl-website' || return

  echo "Production frontend deployed. Test https://sdl.org.mk"
}

# Deploy to DEV: https://internal-dev.sdl.org.mk
sdl-deploy-dev() {
  sdl-build-frontend || return
  sdl-dev-frontend-backup || return

  echo "Uploading dev frontend..."
  sdl-sync-build "$SDL_FRONTEND_DIR"/dist/frontend/browser/ \
    "$SDL_DEV_FRONTEND_REMOTE/" || return

  ssh "$SDL_VPS_HOST" \
    "chown -R sdl:sdl '$SDL_DEV_FRONTEND_REMOTE'" || return

  echo "Dev frontend deployed. Test https://internal-dev.sdl.org.mk"
  echo "The existing NestJS API and Strapi CMS are shared."
}

sdl-test-admin() {
  if [[ ! -d "$SDL_ADMIN_DIR" ]]; then
    echo "Admin project not found: $SDL_ADMIN_DIR" >&2
    return 1
  fi

  echo "Running admin tests..."
  (cd "$SDL_ADMIN_DIR" && npm run test:ci) || {
    echo "Admin tests failed. Deployment aborted." >&2
    return 1
  }
}

# Deploy membership admin: https://admin.sdl.org.mk
# Static Angular build; /api is proxied to the shared NestJS backend by Nginx.
sdl-deploy-admin() {
  sdl-test-admin || return

  echo "Building Angular admin..."
  (cd "$SDL_ADMIN_DIR" && npm run build) || return

  if [[ ! -f "$SDL_ADMIN_DIR/dist/sdl-admin/browser/index.html" ]]; then
    echo "Build output not found: dist/sdl-admin/browser/index.html" >&2
    return 1
  fi

  local stamp
  stamp="$(date +%Y-%m-%d-%H%M%S)"

  echo "Backing up admin directory on VPS..."
  ssh "$SDL_VPS_HOST" \
    "mkdir -p '$SDL_ADMIN_REMOTE'
     if [ -n \"\$(ls -A '$SDL_ADMIN_REMOTE')\" ]; then
       cp -a '$SDL_ADMIN_REMOTE' '${SDL_ADMIN_REMOTE}.backup-${stamp}'
     fi" || return

  # --delete removes old hashed bundles so stale chunks don't pile up.
  echo "Uploading admin..."
  rsync -az --delete \
    "$SDL_ADMIN_DIR"/dist/sdl-admin/browser/ \
    "$SDL_VPS_HOST:$SDL_ADMIN_REMOTE/" || return

  ssh "$SDL_VPS_HOST" \
    "chown -R www-data:www-data '$SDL_ADMIN_REMOTE'" || return

  echo "Admin deployed. Test https://admin.sdl.org.mk"
}

# Deploy CMS: https://cms.sdl.org.mk
sdl-deploy-cms() {
  if [[ ! -d "$SDL_NEWS_DIR/src/admin" || ! -f "$SDL_NEWS_DIR/Dockerfile" ]]; then
    echo "Strapi project or Dockerfile not found: $SDL_NEWS_DIR" >&2
    return 1
  fi

  echo "Building and validating Strapi admin locally..."
  (cd "$SDL_NEWS_DIR" && npm run build) || return

  echo "Creating production database and uploads backups..."
  ssh "$SDL_VPS_HOST" 'bash -s' <<'REMOTE'
set -Eeuo pipefail
cd /opt/sdl-cms

stamp="$(date +%Y-%m-%d-%H%M%S)"
backup="backups/pre-deploy-${stamp}"
mkdir -p "$backup"
chmod 700 "$backup"

docker compose --env-file .env.production exec -T db \
  sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  > "$backup/database.sql"

tar -czf "$backup/uploads.tar.gz" uploads
tar -czf "$backup/project-files.tar.gz" \
  --exclude='./backups' \
  --exclude='./uploads' \
  --exclude='./.env.production' \
  --exclude='./node_modules' \
  .

chmod 600 "$backup"/*
echo "Backup created: /opt/sdl-cms/$backup"
REMOTE
  [[ $? -eq 0 ]] || return 1

  echo "Uploading Strapi source..."
  rsync -az \
    --exclude='.env' \
    --exclude='.env.*' \
    --exclude='!.env.example' \
    --exclude='.git/' \
    --exclude='node_modules/' \
    --exclude='uploads/' \
    --exclude='backups/' \
    --exclude='sdl_cms.dump' \
    --exclude='sdl-uploads.tar.gz' \
    --exclude='.DS_Store' \
    --exclude='.strapi-updater.json' \
    "$SDL_NEWS_DIR/" "$SDL_VPS_HOST:/opt/sdl-cms/" || return

  echo "Rebuilding and restarting only the Strapi service..."
  ssh "$SDL_VPS_HOST" 'bash -s' <<'REMOTE'
set -Eeuo pipefail
cd /opt/sdl-cms

test -f .env.production
test -d uploads

docker compose --env-file .env.production build strapi
docker compose --env-file .env.production up -d --no-deps strapi

for attempt in $(seq 1 30); do
  if docker compose --env-file .env.production ps strapi | grep -q 'Up'; then
    if curl -fsS http://127.0.0.1:1337/admin >/dev/null; then
      echo "Strapi admin endpoint is responding."
      docker compose --env-file .env.production ps
      exit 0
    fi
  fi
  sleep 5
done

echo "Strapi did not become healthy in time. Recent logs:"
docker compose --env-file .env.production logs --tail=100 strapi
exit 1
REMOTE
  [[ $? -eq 0 ]] || return 1

  echo "CMS deployment finished. Test https://cms.sdl.org.mk/admin"
}

sdl-deploy-backend() {
  if [[ ! -d "$SDL_BACKEND_DIR" ]]; then
    echo "Backend project not found: $SDL_BACKEND_DIR" >&2
    return 1
  fi

  sdl-test-backend || return

  echo "Building NestJS backend..."
  (cd "$SDL_BACKEND_DIR" && npm run build) || return

  if [[ ! -f "$SDL_BACKEND_DIR/dist/main.js" ]]; then
    echo "Build output not found: dist/main.js" >&2
    return 1
  fi

  local stamp
  stamp="$(date +%Y-%m-%d-%H%M%S)"

  echo "Backing up backend directory on VPS..."
  ssh "$SDL_VPS_HOST" \
    "cp -a '$SDL_BACKEND_REMOTE' '${SDL_BACKEND_REMOTE}.backup-${stamp}'" || return

  # dist/ is pure build output, so --delete is safe there: code removed from
  # the project no longer lingers on the server. .env, assets/ and uploads
  # sit outside dist/ and are never touched.
  echo "Uploading backend build and package files..."
  (cd "$SDL_BACKEND_DIR" && \
    rsync -az --delete dist/ "$SDL_VPS_HOST:$SDL_BACKEND_REMOTE/dist/" && \
    rsync -az package.json package-lock.json \
      "$SDL_VPS_HOST:$SDL_BACKEND_REMOTE/") || return

  echo "Installing dependencies and restarting backend..."
  ssh "$SDL_VPS_HOST" \
    "set -e
     cd '$SDL_BACKEND_REMOTE'
     npm ci --omit=dev
     chown -R sdl:sdl '$SDL_BACKEND_REMOTE'
     systemctl restart sdl-backend
     systemctl --no-pager --full status sdl-backend" || return

  echo "Backend deployment finished."
}

# ==========================================
# SDL MEDIA UPLOADS
# Local source:
#   $SDL_BACKEND_DIR/uploads/
#   $SDL_BACKEND_DIR/assets/
#
# VPS destination:
#   /var/www/sdl/uploads/
#   /var/www/sdl/assets/
# ==========================================

sdl-upload() {
  local category="$1"
  local local_dir
  local remote_dir

  if [[ -z "$category" ]]; then
    echo "Usage: sdl-upload <timeline|members|applications|documents>" >&2
    return 1
  fi

  case "$category" in
    timeline|members|applications|documents)
      ;;
    *)
      echo "Invalid upload category: $category" >&2
      echo "Allowed: timeline, members, applications, documents" >&2
      return 1
      ;;
  esac

  local_dir="$SDL_BACKEND_DIR/uploads/$category"
  remote_dir="$SDL_UPLOAD_REMOTE/$category"

  if [[ ! -d "$local_dir" ]]; then
    echo "Local upload directory not found: $local_dir" >&2
    return 1
  fi

  echo "Preparing remote directory: $remote_dir"

  ssh "$SDL_VPS_HOST" \
    "mkdir -p '$remote_dir' && chown sdl:sdl '$remote_dir'" || return

  echo "Uploading $category..."

  rsync -av \
    --chmod=Du=rwx,Dgo=rx,Fu=rw,Fgo=r \
    "$local_dir/" \
    "$SDL_VPS_HOST:$remote_dir/" || return

  ssh "$SDL_VPS_HOST" \
    "chown -R sdl:sdl '$remote_dir'" || return

  echo "Upload completed: $category"
}

# Upload root-level backend assets:
# Local: $SDL_BACKEND_DIR/assets/
# Remote: /var/www/sdl/assets/
sdl-upload-assets() {
  local local_dir="$SDL_BACKEND_DIR/assets"
  local remote_dir="$SDL_ASSETS_REMOTE"

  if [[ ! -d "$local_dir" ]]; then
    echo "Local assets directory not found: $local_dir" >&2
    return 1
  fi

  echo "Preparing remote directory: $remote_dir"

  ssh "$SDL_VPS_HOST" \
    "mkdir -p '$remote_dir' && chown sdl:sdl '$remote_dir'" || return

  echo "Uploading assets..."

  rsync -av \
    --chmod=Du=rwx,Dgo=rx,Fu=rw,Fgo=r \
    "$local_dir/" \
    "$SDL_VPS_HOST:$remote_dir/" || return

  ssh "$SDL_VPS_HOST" \
    "chown -R sdl:sdl '$remote_dir'" || return

  echo "Assets upload completed: $remote_dir"
}

sdl-upload-timeline() {
  sdl-upload timeline
}

sdl-upload-members() {
  sdl-upload members
}

sdl-upload-applications() {
  sdl-upload applications
}

sdl-upload-documents() {
  sdl-upload documents
}

sdl-nginx-test() {
  ssh "$SDL_VPS_HOST" 'nginx -t'
}

sdl-nginx-reload() {
  ssh "$SDL_VPS_HOST" 'nginx -t && systemctl reload nginx'
}

sdl-help() {
  cat <<'HELP'
SDL deployment commands:

  sdl-vps                  Connect to the VPS
  sdl-deploy-dev           Test, build and deploy the DEV frontend
  sdl-deploy-frontend      Test, build and deploy the PRODUCTION frontend
  sdl-deploy-cms           Deploy and restart the Strapi CMS
  sdl-deploy-backend       Test, build, deploy and restart the NestJS backend
  sdl-deploy-admin         Test, build and deploy the membership admin

  sdl-test-frontend        Run frontend tests with coverage
  sdl-test-backend         Run backend tests with coverage
  sdl-test-admin           Run admin tests

  sdl-upload-timeline      Upload timeline images
  sdl-upload-members       Upload member images
  sdl-upload-applications  Upload application images
  sdl-upload-documents     Upload documents
  sdl-upload-assets        Upload backend assets

  sdl-frontend-backup      Back up the production frontend
  sdl-status               Show backend, website renderer and Nginx status
  sdl-logs                 Show recent backend logs
  sdl-logs-follow          Follow backend logs
  sdl-nginx-test           Validate Nginx configuration
  sdl-nginx-reload         Validate and reload Nginx
  sdl-help                 Show this help

Dev and production share the existing NestJS API and Strapi CMS.
Dev deployment does not restart the backend or reload Nginx.
HELP
}

alias sdlssh='sdl-vps'
alias sdlfe='sdl-deploy-frontend'
alias sdlbe='sdl-deploy-backend'
alias sdldev='sdl-deploy-dev'
alias sdladmin='sdl-deploy-admin'
alias sdltimeline='sdl-upload-timeline'
alias sdlmembers='sdl-upload-members'
alias sdlapplications='sdl-upload-applications'
alias sdldocuments='sdl-upload-documents'
alias sdlassets='sdl-upload-assets'
alias sdlstat='sdl-status'
alias sdllogs='sdl-logs'
alias sdllogsf='sdl-logs-follow'
alias sdlhelp='sdl-help'
