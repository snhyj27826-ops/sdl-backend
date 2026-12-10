# internal-dev.sdl.org.mk: test copy of the website. Versioned in
# sdl-backend/deploy/nginx; apply with apply.sh.
server {

    server_name internal-dev.sdl.org.mk;

    root /var/www/internal-dev.sdl.org.mk;
    index index.csr.html index.html;

    include snippets/sdl-website-headers.conf;
    # A test copy: keep it out of search engines.
    add_header X-Robots-Tag "noindex, nofollow" always;

    location /api/ {
        include snippets/sdl-api-proxy.conf;
    }

    # Never public: membership applications and scans (personal data), and
    # files of website content that is hidden. sdl-backend serves them to
    # signed-in staff only. ^~ also keeps the regex locations below away.
    location ^~ /uploads/applications/ {
        return 404;
    }

    location ^~ /uploads/hidden/ {
        return 404;
    }

    location /uploads/ {
        alias /var/www/sdl/uploads/;
        access_log off;
        expires 7d;
        add_header Cache-Control "public";
        include snippets/sdl-website-headers.conf;
        add_header X-Robots-Tag "noindex, nofollow" always;
    }

    location / {
        try_files $uri /index.csr.html /index.html;
    }

    listen [::]:443 ssl; # managed by Certbot
    listen 443 ssl; # managed by Certbot
    ssl_certificate /etc/letsencrypt/live/internal-dev.sdl.org.mk/fullchain.pem; # managed by Certbot
    ssl_certificate_key /etc/letsencrypt/live/internal-dev.sdl.org.mk/privkey.pem; # managed by Certbot
    include /etc/letsencrypt/options-ssl-nginx.conf; # managed by Certbot
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem; # managed by Certbot

}
server {
    if ($host = internal-dev.sdl.org.mk) {
        return 301 https://$host$request_uri;
    } # managed by Certbot


    listen 80;
    listen [::]:80;

    server_name internal-dev.sdl.org.mk;
    return 404; # managed by Certbot


}
