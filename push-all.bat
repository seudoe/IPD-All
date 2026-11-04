@echo off
echo === internScraper ===
cd C:\Users\4dmin\Downloads\iFind30\IPD\internScraper
git push --set-upstream origin main
echo.

echo === vectoriser ===
cd C:\Users\4dmin\Downloads\iFind30\IPD\vectoriser
git push --set-upstream origin main
echo.

echo === resume-extractor-v3 ===
cd C:\Users\4dmin\Downloads\iFind30\IPD\resume-extractor-v3
git push --set-upstream origin main
echo.

echo === resume-data (submodule super-repo) ===
cd C:\Users\4dmin\Downloads\iFind30\IPD\resume-data
git add -A
git commit -m "chore: update submodule pointers (ifind, internScraper, resume-extractor-v3, vectoriser)"
git push --set-upstream origin main
echo.

echo === DONE ===
