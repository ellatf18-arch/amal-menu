package com.example.ui.components

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Map
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.BuildConfig
import com.example.ui.theme.AmalEmerald
import com.example.ui.theme.AmalForest
import com.example.ui.theme.AmalGold
import com.example.ui.theme.AmalMint
import com.example.ui.theme.AmalPine
import com.google.android.gms.maps.model.CameraPosition
import com.google.android.gms.maps.model.LatLng
import com.google.maps.android.compose.GoogleMap
import com.google.maps.android.compose.MapUiSettings
import com.google.maps.android.compose.Marker
import com.google.maps.android.compose.MarkerState
import com.google.maps.android.compose.rememberCameraPositionState

data class MapPinItem(
    val id: String,
    val title: String,
    val subtitle: String,
    val category: String,
    val latitude: Double,
    val longitude: Double
)

internal fun isMapsKeyConfigured(rawKey: String?): Boolean {
    val trimmed = rawKey?.trim().orEmpty()
    return trimmed.isNotEmpty() &&
        trimmed != "MY_MAPS_API_KEY" &&
        !trimmed.startsWith("YOUR_", ignoreCase = true) &&
        !trimmed.equals("null", ignoreCase = true)
}

@Composable
fun JimmaMapPanel(
    pins: List<MapPinItem>,
    selectedPinId: String?,
    onSelectPin: (MapPinItem) -> Unit,
    modifier: Modifier = Modifier,
    mapsApiKey: String = BuildConfig.MAPS_API_KEY
) {
    val context = LocalContext.current
    val hasValidMapsKey = remember(mapsApiKey) {
        isMapsKeyConfigured(mapsApiKey)
    }
    val jimmaCenter = remember { LatLng(7.6739, 36.8344) }
    val selectedPin = pins.firstOrNull { it.id == selectedPinId } ?: pins.firstOrNull()

    Card(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(20.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp)
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = Icons.Filled.Map,
                        contentDescription = "Jimma Business Map",
                        tint = AmalEmerald
                    )
                    Spacer(Modifier.width(8.dp))
                    Column {
                        Text(
                            text = "Jimma Geospatial Network",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = if (hasValidMapsKey) "Google Maps Platform Active (7.67°N, 36.83°E)"
                            else "Interactive Jimma Vector Grid • Add MAPS_API_KEY for live tiles",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                if (selectedPin != null) {
                    OutlinedButton(
                        onClick = {
                            val uri = Uri.parse(
                                "geo:${selectedPin.latitude},${selectedPin.longitude}?q=${selectedPin.latitude},${selectedPin.longitude}(${Uri.encode(selectedPin.title)})"
                            )
                            val intent = Intent(Intent.ACTION_VIEW, uri)
                            try {
                                context.startActivity(intent)
                            } catch (_: Exception) {
                                // Fallback browser URL if Google Maps app is absent
                                val webIntent = Intent(
                                    Intent.ACTION_VIEW,
                                    Uri.parse("https://maps.google.com/?q=${selectedPin.latitude},${selectedPin.longitude}")
                                )
                                runCatching { context.startActivity(webIntent) }
                            }
                        },
                        modifier = Modifier.testTag("open_external_maps_button")
                    ) {
                        Icon(Icons.AutoMirrored.Filled.OpenInNew, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Directions")
                    }
                }
            }

            Spacer(Modifier.height(12.dp))

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(220.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .border(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.4f), RoundedCornerShape(16.dp))
            ) {
                if (hasValidMapsKey) {
                    val cameraPositionState = rememberCameraPositionState {
                        position = CameraPosition.fromLatLngZoom(
                            selectedPin?.let { LatLng(it.latitude, it.longitude) } ?: jimmaCenter,
                            13.5f
                        )
                    }
                    GoogleMap(
                        modifier = Modifier
                            .fillMaxSize()
                            .testTag("jimma_google_map"),
                        cameraPositionState = cameraPositionState,
                        uiSettings = MapUiSettings(zoomControlsEnabled = true, compassEnabled = true)
                    ) {
                        pins.forEach { pin ->
                            Marker(
                                state = MarkerState(position = LatLng(pin.latitude, pin.longitude)),
                                title = pin.title,
                                snippet = pin.subtitle,
                                onClick = {
                                    onSelectPin(pin)
                                    false
                                }
                            )
                        }
                    }
                } else {
                    JimmaVectorGridFallback(
                        pins = pins,
                        selectedPinId = selectedPin?.id,
                        onSelectPin = onSelectPin
                    )
                }
            }

            if (pins.isNotEmpty()) {
                Spacer(Modifier.height(10.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    pins.take(3).forEach { pin ->
                        val isSelected = pin.id == selectedPin?.id
                        Surface(
                            modifier = Modifier
                                .weight(1f)
                                .clickable { onSelectPin(pin) },
                            shape = RoundedCornerShape(12.dp),
                            color = if (isSelected) AmalPine else MaterialTheme.colorScheme.surfaceVariant,
                            tonalElevation = if (isSelected) 3.dp else 0.dp
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Filled.LocationOn,
                                    contentDescription = pin.title,
                                    tint = if (isSelected) AmalGold else AmalEmerald,
                                    modifier = Modifier.size(16.dp)
                                )
                                Spacer(Modifier.width(4.dp))
                                Text(
                                    text = pin.title,
                                    style = MaterialTheme.typography.labelLarge,
                                    color = if (isSelected) Color.White else MaterialTheme.colorScheme.onSurface,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun JimmaVectorGridFallback(
    pins: List<MapPinItem>,
    selectedPinId: String?,
    onSelectPin: (MapPinItem) -> Unit
) {
    BoxWithConstraints(
        modifier = Modifier
            .fillMaxSize()
            .testTag("jimma_vector_grid_fallback")
            .background(
                Brush.linearGradient(
                    colors = listOf(AmalForest, AmalPine, Color(0xFF0A3224))
                )
            )
    ) {
        val containerWidth = maxWidth
        val containerHeight = maxHeight
        Canvas(modifier = Modifier.fillMaxSize()) {

            // Topographic grid lines
            val stepX = size.width / 6f
            val stepY = size.height / 5f
            for (i in 1..5) {
                drawLine(
                    color = AmalMint.copy(alpha = 0.12f),
                    start = Offset(stepX * i, 0f),
                    end = Offset(stepX * i, size.height),
                    strokeWidth = 1.5f
                )
            }
            for (j in 1..4) {
                drawLine(
                    color = AmalMint.copy(alpha = 0.12f),
                    start = Offset(0f, stepY * j),
                    end = Offset(size.width, stepY * j),
                    strokeWidth = 1.5f
                )
            }

            // Awetu River & Jiren Road arterial paths
            val riverPath = Path().apply {
                moveTo(0f, size.height * 0.65f)
                cubicTo(
                    size.width * 0.35f, size.height * 0.45f,
                    size.width * 0.65f, size.height * 0.72f,
                    size.width, size.height * 0.38f
                )
            }
            drawPath(riverPath, color = Color(0xFF38BDF8).copy(alpha = 0.38f), style = Stroke(width = 8f))

            val arterialRoad = Path().apply {
                moveTo(size.width * 0.12f, size.height * 0.85f)
                lineTo(size.width * 0.52f, size.height * 0.50f)
                lineTo(size.width * 0.88f, size.height * 0.20f)
            }
            drawPath(arterialRoad, color = AmalGold.copy(alpha = 0.35f), style = Stroke(width = 4f))
        }

        // Zone Labels
        Text(
            text = "Jiren Hill",
            style = MaterialTheme.typography.labelSmall,
            color = Color.White.copy(alpha = 0.55f),
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(12.dp)
        )
        Text(
            text = "Awetu Central • Merkato",
            style = MaterialTheme.typography.labelSmall,
            color = Color.White.copy(alpha = 0.55f),
            modifier = Modifier
                .align(Alignment.BottomStart)
                .padding(12.dp)
        )

        // Interactive Pin Overlays mapped from Jimma bounding box
        val minLat = 7.664
        val maxLat = 7.690
        val minLon = 36.824
        val maxLon = 36.856

        pins.take(6).forEachIndexed { index, pin ->
            val normX = ((pin.longitude - minLon) / (maxLon - minLon)).toFloat().coerceIn(0.12f, 0.85f)
            val normY = (1f - ((pin.latitude - minLat) / (maxLat - minLat)).toFloat()).coerceIn(0.15f, 0.78f)
            val isSelected = pin.id == selectedPinId

            val maxX = (containerWidth - 112.dp).coerceAtLeast(8.dp)
            val maxY = (containerHeight - 36.dp).coerceAtLeast(8.dp)
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(
                        start = maxX * normX,
                        top = maxY * normY
                    )
            ) {
                Surface(
                    modifier = Modifier
                        .clickable { onSelectPin(pin) },
                    shape = RoundedCornerShape(14.dp),
                    color = if (isSelected) AmalGold else AmalSurfaceOverlay,
                    shadowElevation = 4.dp
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(
                            modifier = Modifier
                                .size(8.dp)
                                .clip(CircleShape)
                                .background(if (isSelected) AmalForest else AmalMint)
                        )
                        Spacer(Modifier.width(5.dp))
                        Text(
                            text = pin.title.take(16),
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.Bold,
                            color = if (isSelected) AmalForest else Color.White
                        )
                    }
                }
            }
        }
    }
}

private val AmalSurfaceOverlay = Color(0xCC0F3D2E)
