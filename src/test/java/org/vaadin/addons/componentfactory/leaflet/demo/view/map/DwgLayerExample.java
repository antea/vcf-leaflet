package org.vaadin.addons.componentfactory.leaflet.demo.view.map;

import com.helger.commons.url.URLValidator;
import com.vaadin.flow.component.button.Button;
import com.vaadin.flow.component.contextmenu.MenuItem;
import com.vaadin.flow.component.contextmenu.SubMenu;
import com.vaadin.flow.component.menubar.MenuBar;
import com.vaadin.flow.component.orderedlayout.HorizontalLayout;
import com.vaadin.flow.component.textfield.TextField;
import com.vaadin.flow.router.PageTitle;
import com.vaadin.flow.router.Route;
import lombok.extern.slf4j.Slf4j;
import org.vaadin.addons.componentfactory.leaflet.LeafletMap;
import org.vaadin.addons.componentfactory.leaflet.controls.LayersControl;
import org.vaadin.addons.componentfactory.leaflet.controls.ScaleControl;
import org.vaadin.addons.componentfactory.leaflet.demo.LeafletDemoApp;
import org.vaadin.addons.componentfactory.leaflet.demo.components.ExampleContainer;
import org.vaadin.addons.componentfactory.leaflet.layer.dwg.DwgLayer;
import org.vaadin.addons.componentfactory.leaflet.layer.map.options.DefaultMapOptions;
import org.vaadin.addons.componentfactory.leaflet.layer.map.options.MapOptions;
import org.vaadin.addons.componentfactory.leaflet.plugins.mouseposition.MousePosition;
import org.vaadin.addons.componentfactory.leaflet.plugins.mouseposition.MousePositionOptions;
import org.vaadin.addons.componentfactory.leaflet.types.CustomSimpleCrs;
import org.vaadin.addons.componentfactory.leaflet.types.LatLng;

import java.awt.*;

import static org.vaadin.addons.componentfactory.leaflet.layer.dwg.PdfExportSettings.ColorPolicy.kGrayscale;
import static org.vaadin.addons.componentfactory.leaflet.layer.dwg.PdfExportSettings.ColorPolicy.kMono;

/**
 * Example layout that demonstrates the functionalities of the {@link DwgLayer}.
 */
@Slf4j
@PageTitle("DWG layer")
@Route(value = "map/dwg", layout = LeafletDemoApp.class)
public class DwgLayerExample extends ExampleContainer {
    public static final String pidDescription = "PID";
    public static final int MAX_ZOOM = 10;

    @Override
    protected void initDemo() {
        addLeafletMap();
    }

    private void addLeafletMap() {
        MapOptions options = new DefaultMapOptions();
        options.setSupportedCrs(CustomSimpleCrs.BaseCrs.L_CRS_Simple);
        options.setZoomAnimation(false);
        options.setFadeAnimation(false);
        options.setBounceAtZoomLimits(false);
        options.setInertia(true);

        LeafletMap leafletMap = new LeafletMap(options);

        MousePositionOptions mousePositionOptions = new MousePositionOptions();
        mousePositionOptions.setPrefix("Lat ");
        mousePositionOptions.setSeparator(" : Lon ");
        mousePositionOptions.setWrapLng(false);
        new MousePosition(mousePositionOptions).addTo(leafletMap);
        new ScaleControl().addTo(leafletMap);
        LayersControl layersControl = new LayersControl();
        layersControl.addTo(leafletMap);

        DwgLayer layer = new DwgLayer("https://tiles.anteash.com/native/-2071581089"); // Normal
        layer.addTo(leafletMap);
        layersControl.addBaseLayer(layer, pidDescription);

        // Add the listeners to the layer.
        layer.onLoadingStart(event ->
                log.info("{} is loading.", layer.getUrl()));
        layer.onLoadingEnd(event ->
                log.info("{} finished loading.", layer.getUrl()));
        layer.onError(event ->
                log.info("{} Error: {}", layer.getUrl(), event.getMessage()));

        // let's try to reset the options <em>after</em> the map was created, but before it is drawn
        leafletMap.setMapOptions(options);
        leafletMap.setMinZoom(0);
        leafletMap.setMaxZoom(MAX_ZOOM);
        leafletMap.setView(new LatLng(0, 0), 0); // Set view allows to trigger the initialization of the added layers.
        addToContent(leafletMap);

        // Add the buttons with the controls of the DWG layer.
        addToContent(createOpenFileFromUrl(layer));
        addToContent(new HorizontalLayout(
                exampleDrawingsToMenu(layer),
                examplePdfDownload(layer),
                createSwitchBackgroundColorButton(layer)
        ));
    }

    /**
     * Creates a {@link MenuBar} with a few example drawings.
     */
    private MenuBar exampleDrawingsToMenu(DwgLayer dwgLayer) {
        MenuBar menuBar = new MenuBar();
        MenuItem drawings = menuBar.addItem("≡ Drawings");
        SubMenu subMenu = drawings.getSubMenu();

        // Add the drawings.
        subMenu.addItem("Normal", event -> dwgLayer.setUrlAndLoadFile("https://tiles.anteash.com/native/-2071581089"));
        subMenu.addItem("Wipeouts", event -> dwgLayer.setUrlAndLoadFile("https://tiles.anteash.com/native/172356883716849073"));
        subMenu.addItem("Color", event -> dwgLayer.setUrlAndLoadFile("https://tiles.anteash.com/native/-264730849"));
        subMenu.addItem("Treste", event -> dwgLayer.setUrlAndLoadFile("https://tiles.anteash.com/native/20190314164342760"));
        subMenu.addItem("Big Drawing", event -> dwgLayer.setUrlAndLoadFile("https://tiles.anteash.com/native/2985574214283616522"));

        return menuBar;
    }

    /**
     * Creates a {@link MenuBar} with a few example PDF export configurations.
     */
    private MenuBar examplePdfDownload(DwgLayer dwgLayer) {
        MenuBar menuBar = new MenuBar();
        MenuItem drawings = menuBar.addItem("≡ PDF Export");
        SubMenu subMenu = drawings.getSubMenu();

        // Add the drawings.
        subMenu.addItem("Default", event -> dwgLayer.downloadPdf("default_export.pdf"));
        subMenu.addItem("Black BG", event -> dwgLayer.downloadPdf("black_bg_export.pdf", Color.BLACK));
        subMenu.addItem("Grayscale (White BG)", event -> dwgLayer.downloadPdf("grayscale_export.pdf", kGrayscale));
        subMenu.addItem("Grayscale (Black BG)", event -> dwgLayer.downloadPdf("grayscale_export.pdf", Color.BLACK, kGrayscale));
        subMenu.addItem("Mono (White BG)", event -> dwgLayer.downloadPdf("mono_export.pdf", kMono));
        // This last print shows that the background color is forced to white when we have ColorPolicy.kMono
        subMenu.addItem("Mono (Black BG)", event -> dwgLayer.downloadPdf("mono_export.pdf", Color.BLACK, kMono));

        return menuBar;
    }

    /**
     * Creates a button that switches the background color of the given layer, between {@link Color#WHITE} and
     * {@link Color#BLACK}.
     */
    private Button createSwitchBackgroundColorButton(DwgLayer dwgLayer) {
        Button button = new Button("Switch Background");
        button.addClickListener(event -> {
            if (0 == dwgLayer.getBackgroundColor()) {
                dwgLayer.setBackgroundColor(Color.WHITE);
            } else {
                dwgLayer.setBackgroundColor(Color.BLACK);
            }
        });
        return button;
    }

    /**
     * Creates the horizontal layout that allows to change set a URL of a drawing file and then open it in the given
     * layer.
     */
    private HorizontalLayout createOpenFileFromUrl(DwgLayer dwgLayer) {
        TextField urlTextField = new TextField("", dwgLayer.getUrl(), "https://tiles.anteash.com/native/123");
        urlTextField.setWidthFull();

        Button button = new Button("Show");
        button.addClickListener(event -> {
            String value = urlTextField.getValue();
            if (URLValidator.isValid(value)) {
                urlTextField.setManualValidation(true);
                dwgLayer.setUrlAndLoadFile(value);
            } else {
                urlTextField.setManualValidation(false);
            }
        });

        HorizontalLayout horizontalLayout = new HorizontalLayout(button, urlTextField);
        horizontalLayout.setWidthFull();
        return horizontalLayout;
    }
}
