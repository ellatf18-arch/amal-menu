package com.example.data.repository

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.example.core.i18n.AmalCurrency
import com.example.core.i18n.AmalLanguage
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.amalDataStore: DataStore<Preferences> by preferencesDataStore(name = "amal_prefs")

class AmalPreferencesRepository(private val context: Context) {
    private val keyLanguage = stringPreferencesKey("language_code")
    private val keyCurrency = stringPreferencesKey("currency_code")

    val languageFlow: Flow<AmalLanguage> = context.amalDataStore.data.map { prefs ->
        AmalLanguage.fromCode(prefs[keyLanguage] ?: "EN")
    }

    val currencyFlow: Flow<AmalCurrency> = context.amalDataStore.data.map { prefs ->
        AmalCurrency.fromCode(prefs[keyCurrency] ?: "ETB")
    }

    suspend fun setLanguage(language: AmalLanguage) {
        context.amalDataStore.edit { it[keyLanguage] = language.code }
    }

    suspend fun setCurrency(currency: AmalCurrency) {
        context.amalDataStore.edit { it[keyCurrency] = currency.code }
    }
}
