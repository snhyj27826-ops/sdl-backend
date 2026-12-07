# Nginx vhost for the SDL admin (sdl-admin). Versioned in
# sdl-backend/deploy/nginx; apply with apply.sh.

server {
    server_name admin.sdl.org.mk;

    root /var/www/sdl-admin;
    index index.html;

    # Repeated in every location below that sets its own headers.
    include snippets/sdl-admin-headers.conf;

    # Paper scans are up to 20 MB (MAX_SCAN_BYTES in sdl-backend).
    client_max_body_size 21m;

    location /api/ {
        include snippets/sdl-api-proxy.conf;
    }

    # Hashed bundles can be cached forever; index.html must not be.
    location ~* \.(?:js|css|woff2?|svg|png|ico)$ {
        expires 1y;
        add_header Cache-Control "public, immutable" always;
        include snippets/sdl-admin-headers.conf;
        try_files $uri =404;
    }

    location / {
        add_header Cache-Control "no-cache" always;
        include snippets/sdl-admin-headers.conf;
        try_files $uri $uri/ /index.html;
    }

    listen [::]:443 ssl; # managed by Certbot
    listen 443 ssl; # managed by Certbot
    ssl_certificate /etc/letsencrypt/live/admin.sdl.org.mk/fullchain.pem; # managed by Certbot
    ssl_certificate_key /etc/letsencrypt/live/admin.sdl.org.mk/privkey.pem; # managed by Certbot
    include /etc/letsencrypt/options-ssl-nginx.conf; # managed by Certbot
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem; # managed by Certbot

}


server {
    if ($host = admin.sdl.org.mk) {
        return 301 https://$host$request_uri;
    } # managed by Certbot


    listen 80;
    listen [::]:80;
    server_name admin.sdl.org.mk;
    return 404; # managed by Certbot


}
