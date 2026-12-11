# Compare Briefs covers

Run `npm run dev` and open `/scripts/cover-review/index.html` on the URL Vite prints.
The separate Vite entry reads the repository's paper and tech fixtures. It does
not use the reader's workspace, contact a feed endpoint or ship in the production build.

A uses the original PaperSlide cover. B passes the topic to the same component
to opt into the illustrated Briefs layout. Both receive the same post, heading,
metric, authors and source. Use the picker or Back and Next to change posts.
On phones, use A/B to switch while retaining the selection. Checks measures both
variants after fonts load and after viewport changes. The zero-based indexes
in the report correspond to the picker. It checks the outer card, heading versus
metric overlap and CSS clamping of summary paragraphs. It does not count the
two-line bibliographic title limit or truncation already present in the data.
Small art means the flexible art band is under 80 CSS pixels tall.

## Review on 12 December 2026

Reference commit `199c4fd`. Browser comparison using 123 papers and 40 tech
posts at each size. The phone layout reserves the same 54 px navigation
and 46 px dock as the app, with no simulated safe-area insets.

| Viewport | A overflow | B overflow | A clipped summaries | B clipped summaries | B small art |
| --- | ---: | ---: | ---: | ---: | ---: |
| 320 × 568 | 3 | 0 | 7 | 0 | 24 |
| 360 × 640 | 0 | 0 | 7 | 0 | 0 |
| 360 × 720 | 0 | 0 | 7 | 0 | 0 |
| 375 × 667 | 0 | 0 | 6 | 0 | 0 |
| 390 × 844 | 0 | 0 | 6 | 0 | 0 |
| 430 × 932 | 0 | 0 | 5 | 0 | 0 |
| 1280 × 720 | 0 | 0 | 4 | 0 | 0 |
| 1440 × 900 | 0 | 0 | 4 | 0 | 0 |

Neither variant had measured headline/metric overlap. At the smallest size,
the illustrated cover deliberately gives space back to the text. The 3D survey
and the code-heavy systems and agent posts are useful visual spot checks.
Also open the real app on /papers and verify the channel switch, previous/next
slide, dock, and vertical navigation. Check the classic build with
`VITE_BRIEF_COVERS=classic npm run build`. The default build uses B on Briefs.

These are paired layout comparisons. A reader experiment would separately
require balanced exposure, a defined audience and outcomes such as opening
the second slide and opening a source. No production users were enrolled.
