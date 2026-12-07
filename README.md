# Mike Golf Romeo

A coordinate and military grid converter with a map. It runs in the browser, installs as an app, and works offline once loaded. Your coordinates stay on the device; only a short map link is sent out, to be followed to the place it names. The page also loads map tiles and asks roughly where you are, so the map opens nearby.

**[Open the app](https://adambrest.github.io/military-coordinate-converter/)**

## Formats

Paste one point or a whole list. Formats can be mixed in one paste, and the app detects which is which.

| Format | In | Out |
| --- | --- | --- |
| Latitude and longitude: decimal degrees, degrees and minutes, or degrees, minutes and seconds | yes | yes |
| Global MGRS, from the 100 km square down to 1 m | yes | yes |
| UTM with its zone | yes | yes |
| Country grid references, short or full (see below) | yes | yes |
| Google Maps and Apple Maps links, including short links | yes | |
| Google Maps links, one per point | | yes |
| GPX waypoints and tracks | yes | yes |

Lists can be one point per line or split by commas, semicolons or tabs, so a spreadsheet column pastes straight in. A label beside a coordinate becomes that point's name.

## Country grids

Five places have their own grid, each set up to match the maps in use there. A point inside one of them is written in that grid unless you choose another.

| Grid | Basis |
| --- | --- |
| Singapore MGR | Kertau 1968, rectified skew orthomorphic (EPSG:3168) |
| Brunei MGR | Timbalai 1948, transverse Mercator |
| Taiwan MGR | WGS 84, UTM zone 51N |
| Thailand MGR | WGS 84, UTM zone 47N |
| Australia MGR | MGA, UTM zone 56S |

Each grid's precision, and whether references are written short or in full, is set in Settings. Global MGRS and UTM cover everywhere else and are switched on in Settings.

## Converter

Type or paste coordinates on the left and read them in another format on the right. Rows can be named, reordered, deleted and undone. The result can be copied as tab-separated text, viewed on a map, or exported.

## Point Picker

The same list of points, worked on a map.

- Street, topographic and satellite layers.
- A grid overlay in the format you are writing, with numbered lines.
- Add points at the crosshair, or type and paste them into the table.
- Name points and see the distance along them.
- Live location with reported accuracy.
- Full screen.

The converter and the Point Picker share one list. A point added, moved, renamed or deleted on one tab changes on the other.

## Export

- **Map image.** A PNG of the current view, or one fitted to every point, with grid, point names, a scale bar and map credits.
- **GPX.** Waypoints, or a track when the points are joined. GPX files can also be imported.
- **Google Maps.** Joined points open as one route. Otherwise each point gets its own link.
- **Copy.** Tab-separated rows for a spreadsheet or a message.

## Coming soon

**Shared projects.** A list of points that several people can edit at once, opened from its own link and kept apart from your personal list. See the [roadmap](docs/roadmap.md) for the plan.

## Maps

Street maps are from OpenStreetMap, topographic maps from OpenTopoMap (CC-BY-SA), and imagery from Esri. Contours come from SRTM data, so they show the shape of the ground, not surveyed heights.

## Development

The app is plain HTML, CSS and JavaScript with no build step. Open `index.html` through any local web server.

```sh
npm install
npm test            # unit tests, about 20 seconds
npm run test:all    # unit tests, then every browser suite (Playwright)
```

See [offline map estimates](docs/offline-maps.md) and the [roadmap](docs/roadmap.md).

## License

[MIT](LICENSE.md)
