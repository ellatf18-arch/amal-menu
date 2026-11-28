package com.example.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

private val AmalDarkColorScheme = darkColorScheme(
    primary = AmalMint,
    onPrimary = AmalForest,
    primaryContainer = AmalPine,
    onPrimaryContainer = AmalOnSurfaceDark,
    secondary = AmalGold,
    onSecondary = AmalForest,
    secondaryContainer = Color(0xFF453408),
    onSecondaryContainer = Color(0xFFFFE59D),
    tertiary = AmalEmerald,
    onTertiary = Color.White,
    background = AmalDarkBackground,
    onBackground = AmalOnSurfaceDark,
    surface = AmalSurfaceDark,
    onSurface = AmalOnSurfaceDark,
    surfaceVariant = AmalSurfaceVariantDark,
    onSurfaceVariant = AmalOnSurfaceMutedDark,
    outline = Color(0xFF285945),
    error = AmalError,
    onError = Color.White
)

private val AmalLightColorScheme = lightColorScheme(
    primary = AmalPine,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFD5F3E0),
    onPrimaryContainer = AmalForest,
    secondary = AmalGold,
    onSecondary = AmalForest,
    secondaryContainer = Color(0xFFFEF0C7),
    onSecondaryContainer = Color(0xFF3E2C00),
    tertiary = AmalEmerald,
    onTertiary = Color.White,
    background = AmalOffWhite,
    onBackground = AmalOnSurfaceLight,
    surface = AmalSurfaceLight,
    onSurface = AmalOnSurfaceLight,
    surfaceVariant = AmalSurfaceVariantLight,
    onSurfaceVariant = AmalOnSurfaceMutedLight,
    outline = Color(0xFFBDD4C7),
    error = AmalError,
    onError = Color.White
)

val AmalShapes = Shapes(
    extraSmall = RoundedCornerShape(6.dp),
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(22.dp),
    extraLarge = RoundedCornerShape(28.dp)
)

@Composable
fun AmalTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    val colorScheme = if (darkTheme) AmalDarkColorScheme else AmalLightColorScheme
    MaterialTheme(
        colorScheme = colorScheme,
        typography = AmalTypography,
        shapes = AmalShapes,
        content = content
    )
}
