package org.vaadin.addons.componentfactory.leaflet.demo.view.map;

import com.vaadin.flow.component.button.Button;
import com.vaadin.flow.component.orderedlayout.HorizontalLayout;
import com.vaadin.flow.router.PageTitle;
import com.vaadin.flow.router.Route;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.Setter;
import org.jetbrains.annotations.NotNull;
import org.vaadin.addons.componentfactory.leaflet.LeafletMap;
import org.vaadin.addons.componentfactory.leaflet.controls.LayersControl;
import org.vaadin.addons.componentfactory.leaflet.controls.ScaleControl;
import org.vaadin.addons.componentfactory.leaflet.demo.LeafletDemoApp;
import org.vaadin.addons.componentfactory.leaflet.demo.components.ExampleContainer;
import org.vaadin.addons.componentfactory.leaflet.layer.map.options.DefaultMapOptions;
import org.vaadin.addons.componentfactory.leaflet.layer.map.options.MapOptions;
import org.vaadin.addons.componentfactory.leaflet.layer.raster.TileLayer;
import org.vaadin.addons.componentfactory.leaflet.plugins.mouseposition.MousePosition;
import org.vaadin.addons.componentfactory.leaflet.plugins.mouseposition.MousePositionOptions;
import org.vaadin.addons.componentfactory.leaflet.types.CustomSimpleCrs;
import org.vaadin.addons.componentfactory.leaflet.types.LatLng;
import org.vaadin.addons.componentfactory.leaflet.types.LatLngBounds;
import org.vaadin.addons.componentfactory.leaflet.types.Point;

@PageTitle("Map CRS set method")
@Route(value = "map/crs", layout = LeafletDemoApp.class)
public class MapCrsExample extends ExampleContainer {

    public static final int DEFAULT_ZOOM = 0;
    public static final int MAX_ZOOM = 5;

    private static final PidInfo pidInfo1 = new PidInfo("LFI PLANIMETRIA GENERALE_05PB", "6692552428045889120",
            309.318027212648d, 352.775475776667, 1398.35408166923, 841.052374599691,
            new double[]{0.000715126456960237, -0.221201504874512, -0.000715126456960237, 1.05300847847737});

    private static final PidInfo pidInfo2 = new PidInfo("1029A2202", "4669216766551089231",
            1626.90119435361, -1186.22184557359, 5571.09040095747, 1460.14321712055,
            new double[]{0.000179498074529204, -0.292025631835736, -0.000179498074529204, 0.418121910760071});

    /**
     * Class containing the information necessary to show a P&ID in the Map.
     */
    @Getter
    @Setter
    @AllArgsConstructor
    private static class PidInfo {

        private String description;
        private String pidRemoveId;
        private double minX;
        private double minY;
        private double width;
        private double height;
        private double[] crs;

        /**
         * @return the {@link CustomSimpleCrs} of this PidInfo.
         */
        public CustomSimpleCrs getSimpleCustomCrs() {
            Point point = new Point(minX, minY);
            Point point2 = new Point(point.getX() + width, point.getY() + height);

            return new CustomSimpleCrs("officeCrs", point, point2, crs[0], crs[1], crs[2], crs[3]);
        }

        /**
         * @return the map {@link LatLngBounds} of this PidInfo.
         */
        public LatLngBounds getMaxBounds() {
            return new LatLngBounds(new LatLng(minY, minX), new LatLng(minY + height, minX + width));
        }

        /**
         * @return the center {@link LatLng} of this PidInfo.
         */
        public LatLng getCenter() {
            return new LatLng(minY + height / 2D, minX + width / 2D);
        }
    }

    @Override
    protected void initDemo() {
        MapOptions options = new DefaultMapOptions();
        options.setSupportedCrs(CustomSimpleCrs.BaseCrs.L_CRS_Simple);

        // Create and set the wrong custom simple crs to the MapOptions.
        options.setCustomSimpleCrs(getWrongCustomCrs());

        LeafletMap leafletMap = new LeafletMap(options);

        MousePositionOptions mousePositionOptions = new MousePositionOptions();
        mousePositionOptions.setPrefix("Lat ");
        mousePositionOptions.setSeparator(" : Lon ");
        mousePositionOptions.setWrapLng(false);
        new MousePosition(mousePositionOptions).addTo(leafletMap);
        new ScaleControl().addTo(leafletMap);
        LayersControl layersControl = new LayersControl();
        layersControl.addTo(leafletMap);

        TileLayer layer = new TileLayer("https://tiles.anteash.com/tile/" + pidInfo1.getPidRemoveId() + "/lod_{z}/layer_{x}_{y}.png");
        layer.setNoWrap(true);
        layer.addTo(leafletMap);
        layersControl.addBaseLayer(layer, pidInfo1.getDescription());

        // let's try to reset the options <em>after</em> the map was created, but before it is drawn
        leafletMap.setMapOptions(options);
        leafletMap.setMaxBounds(new LatLngBounds(new LatLng(100, 0), new LatLng(200, 100))); // Bounds for wrong CRS.
        leafletMap.setMinZoom(0);
        leafletMap.setMaxZoom(MAX_ZOOM);
        leafletMap.setView(new LatLng(150, 50), 0); // View for wrong CRS.
        addToContent(leafletMap);

        // Let's try setting the CRS to the correct one after the map was added to the page.
        leafletMap.setCustomCrs(pidInfo1.getSimpleCustomCrs());
        leafletMap.setMaxBounds(pidInfo1.getMaxBounds());
        leafletMap.setView(pidInfo1.getCenter(), DEFAULT_ZOOM);

        // Add the buttons that change the current the PIDs.
        addToContent(new HorizontalLayout(
                createChangePidButton("PID 1", pidInfo1, leafletMap, layersControl),
                createChangePidButton("PID 2", pidInfo2, leafletMap, layersControl)));
    }

    /**
     * Creates a button that removes the current BaseLayers from the {@link LayersControl} and creates a new one for the
     * given {@link PidInfo}, while updating the CRS of the {@link LeafletMap}.
     */
    private Button createChangePidButton(String caption, PidInfo pidInfo, LeafletMap leafletMap, LayersControl layersControl) {
        return new Button(caption, event -> {
            // Remove the existing layers.
            layersControl.getBaseLayers().values().forEach(baseLayer -> {
                leafletMap.removeLayer(baseLayer);
                layersControl.removeLayer(baseLayer);
            });

            // Add the TileLayer with the new pid.
            TileLayer layer = new TileLayer("https://tiles.anteash.com/tile/" + pidInfo.getPidRemoveId() + "/lod_{z}/layer_{x}_{y}.png");
            layer.setNoWrap(true);
            layer.addTo(leafletMap);
            layersControl.addBaseLayer(layer, pidInfo.getDescription());

            // Update the CRS and reset the view.
            leafletMap.setCustomCrs(pidInfo.getSimpleCustomCrs());
            leafletMap.setMaxBounds(pidInfo.getMaxBounds());
            leafletMap.setView(pidInfo.getCenter(), DEFAULT_ZOOM);
        });
    }

    /**
     * Creates a new CustomSimpleCrs with incorrect data for the current example.
     */
    @NotNull
    private CustomSimpleCrs getWrongCustomCrs() {
        Point point = new Point(0, 100);
        Point point2 = new Point(point.getX() + 100, point.getY() + 100);

        return new CustomSimpleCrs("officeCrs", point, point2, 1, -2, -1, 3);
    }

    /**
     *
     * Map:
     * {
     *   "name": "6692552428045889120",
     *   "extension": "dwg",
     *   "description": "LFI PLANIMETRIA GENERALE_05PB",
     *   "nums_lods": 6,
     *   "native_bbox": {
     *     "x": 309.318027212648,
     *     "y": 352.775475776667,
     *     "w": 1398.35408166923,
     *     "h": 841.052374599691
     *   },
     *   "degrees_bbox": {
     *     "x": -149.5,
     *     "y": -90,
     *     "w": 299,
     *     "h": 180
     *   },
     *   "resolutions": [1.16796875, 0.583984375, 0.2919921875, 0.14599609375, 0.072998046875, 0.0364990234375],
     *   "crs": [0.000715126456960237, -0.221201504874512, -0.000715126456960237, 1.05300847847737],
     *   "pixels": {
     *     "x": 8192,
     *     "y": 4940
     *   },
     *   "version": "17",
     *   "root": "DEMO",
     *   "path": "LFI PLANIMETRIA GENERALE_05PB",
     *   "has_pdf": false
     * }
     *
     * PID
     * {
     *   "name": "4934540697340134666",
     *   "extension": "dwg",
     *   "description": "DN813-405",
     *   "nums_lods": 6,
     *   "native_bbox": {
     *     "x": -0.0367730818061318,
     *     "y": -0.0255275322654143,
     *     "w": 1205.14583397223,
     *     "h": 836.601058960043
     *   },
     *   "degrees_bbox": {
     *     "x": -129.5,
     *     "y": -90,
     *     "w": 259,
     *     "h": 180
     *   },
     *   "resolutions": [1.01171875, 0.505859375, 0.2529296875, 0.12646484375, 0.063232421875, 0.0316162109375],
     *   "crs": [0.000829775095935026, 0.000030513387483509, -0.000829775095935026, 0.847074179868423],
     *   "pixels": {
     *     "x": 8192,
     *     "y": 5704
     *   },
     *   "version": "17",
     *   "root": "DEMO",
     *   "path": "DN813-405",
     *   "has_pdf": false
     * }
     */
}
