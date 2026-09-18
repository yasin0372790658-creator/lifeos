# Third-Party Notices

Attribution for third-party code and assets actually used by this project.

---

## SunCalc

- **Used by:** `src/components/clock/astronomy.ts` — local, offline astronomical
  calculations for the dashboard sky clock widget (sun position, sunrise/sunset,
  solar noon, civil/nautical/astronomical twilight, moon position, moonrise/moonset,
  moon phase & illumination).
- **Package:** `suncalc` (npm) — exact version pinned: **1.9.0**
  (plus dev-time typings `@types/suncalc` 1.9.2)
- **Upstream:** https://github.com/mourner/suncalc
- **License:** BSD-2-Clause — full text in `node_modules/suncalc/LICENSE`.

> Copyright (c) 2011-2015, Vladimir Agafonkin
> All rights reserved.
>
> Redistribution and use in source and binary forms, with or without modification,
> are permitted provided that the following conditions are met:
>
> 1. Redistributions of source code must retain the above copyright notice,
>    this list of conditions and the following disclaimer.
> 2. Redistributions in binary form must reproduce the above copyright notice,
>    this list of conditions and the following disclaimer in the documentation
>    and/or other materials provided with the distribution.
>
> THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
> ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
> WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
> DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
> FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
> DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
> SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
> CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
> OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
> OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

---

## Open-Meteo (network service, not bundled code)

- **Used by:** `src/components/clock/weather/` — *optional* live weather for the
  sky clock widget. The clock, sun/moon, stars, clouds and all astronomy work
  fully offline without this service.
- **Provider:** https://open-meteo.com — no API key required.
- **License/terms:** Open-Meteo is offered under a free, non-commercial license
  for non-commercial use; **commercial production use requires their paid API
  plan or a written agreement.** This application treats Open-Meteo strictly as
  a *replaceable adapter* behind the `WeatherProvider` interface — swapping
  providers (or removing weather entirely) requires no UI changes.
- **Caching:** responses are cached locally for 30 minutes to respect the
  service; no user location is sent anywhere else.

---

## Not bundled (researched only)

- **Meteocons** (https://github.com/basmilius/weather-icons) — MIT. Reviewed as
  the reference for animated weather icons. If bundled later, only the needed
  states will be copied **with their license notice** and recorded here.
- **Sun Clock** (https://github.com/virtualgeoff/sunclock) — MIT. Studied as a
  design reference for the 24-hour solar clock concept. No source copied.
- **Web Weather** (https://github.com/greywen/web-weather) — MIT. Was studied
  as a technical reference for an animated sky scene (2026-09-13); that scene
  was later removed from the app along with its bundled cloud textures, so no
  code or assets from it remain in this repository.
