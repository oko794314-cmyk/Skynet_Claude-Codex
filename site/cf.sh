# Збірка копії сайту для Cloudflare Pages (команда: bash cf.sh, тека: out).
# dl/ та u/ не копіюються: там файли понад 25 МіБ, сторінка бере їх з GitHub.
mkdir -p out && for f in *; do case "$f" in dl|u|out|cf.sh) ;; *) cp -r "$f" out/ ;; esac; done
