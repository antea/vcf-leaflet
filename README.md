# Leaflet for Vaadin

Leaflet for Vaadin component provides a JAVA API for [Leaflet maps library](https://github.com/Leaflet/Leaflet).

This component is based on [leaflet4vaadin](https://github.com/Gubancs/leaflet4vaadin).

## Features
- map configuration
- interactive layers
- map and layer events
- markers
- tooltip and popup binding
- layer groups
- vector layers
- dark theme
- map controls (zoom, layers, scale)
- map state functions
- tile layers
- dwg layers
- GeoJSON support
- support for Leaflet plugins: 
	- [Leaflet.heat](https://github.com/Leaflet/Leaflet.heat)
	- [leaflet.fullscreen](https://github.com/brunob/leaflet.fullscreen)
	- [leaflet-kmz](https://github.com/Raruto/leaflet-kmz)
	- [Leaflet.markercluster](https://github.com/Leaflet/Leaflet.markercluster)
	- [Leaflet.Canvas-Markers](https://github.com/eJuke/Leaflet.Canvas-Markers)
- support for [Esri Leaflet plugins](https://github.com/Esri/esri-leaflet): 
	- L.esri.DynamicMapLayer
	- L.esri.TiledMapLayer 
	- L.esri.Vector.vectorBasemapLayer

##  New features on branch "vaadin23"
- support for Vaadin 23 version
- support for [MousePosition plugin]("https://github.com/ardhi/Leaflet.MousePosition")
- Google Layer
- support for a custom CRS
- MarkerCluster now can set options and the function for the icon creation
- Listeners works always even if they are added after a layer is added to the map
- Basic support for [geoman plugin](https://github.com/geoman-io/leaflet-geoman) editing possibilities:
  - Toolbar Options
  - Creating and deleting layers
  - Setting the layer where the new layers will be added

# Using the component in a Flow application with maven

Add the following dependencies in your pom.xml file:

```xml
<dependency>
   <groupId>org.vaadin.addons.componentfactory</groupId>
   <artifactId>vcf-leaflet</artifactId>
   <version>X.Y.Z</version>
</dependency>
```
```xml
<repository>
   <id>vaadin-addons</id>
   <url>https://maven.vaadin.com/vaadin-addons</url>
</repository>
```

## Example usage

```java
MapOptions options = new DefaultMapOptions();
options.setCenter(new LatLng(47.070121823, 19.204101562500004));
options.setZoom(7);
LeafletMap leafletMap = new LeafletMap(options );
leafletMap.setBaseUrl("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png");
add(leafletMap);
```

## DWG layer

This layer renders a DWG file on the map using the engine provided by the `oda-dwg-wasm` dependency, running in a Web Worker.
It is added to a `LeafletMap` like any other layer, and Leaflet keeps handling pan and zoom.

### Example

- Refer to the [DwgLayerExample.java](src/test/java/org/vaadin/addons/componentfactory/leaflet/demo/view/map/DwgLayerExample.java).

### Requirements
- The browser needs `OffscreenCanvas` support (see [OffscreenCanvas Support]("https://caniuse.com/offscreencanvas")).

### Details
- The browser downloads the DWG directly from a given URL, so that server must allow CORS requests from your application.
- The background of the drawing is `Color.BLACK` by default.
- The file [dwg-font-mapping.js](src/main/resources/META-INF/resources/frontend/dwg/dwg-font-mapping.js) contains the mapping for the fonts, which can be used to replace fonts with those that are available.
- The default font is [AnteaDefault.shx](src/main/resources/META-INF/resources/vcf-dwg/engine/fonts/antea/AnteaDefault.shx), which is used every time the correct font can't be found.
- The drawing coordinates are used as map coordinates and are extracted from the DWG file.

See more examples on [vcf-leaflet-demo](https://github.com/vaadin-component-factory/vcf-leaflet/tree/master/src/test/java/org/vaadin/addons/componentfactory/leaflet/demo/view).

## Development instructions

Starting the test/demo server:
1. Run `mvn jetty:run`.
2. Open http://localhost:9080 in the browser.

## License 

This Add-on is distributed under Apache Licence 2.0.

### Sponsored development
Major pieces of development of this add-on has been sponsored by multiple customers of Vaadin. Read more about Expert on Demand at: [Support](https://vaadin.com/support) and [Pricing](https://vaadin.com/pricing).
