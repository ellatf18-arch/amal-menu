package com.example

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModelProvider.AndroidViewModelFactory.Companion.APPLICATION_KEY
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.example.core.i18n.AmalLanguage
import com.example.core.security.configureAppCheck
import com.example.data.local.AmalRoomDatabase
import com.example.data.repository.AmalAiRepository
import com.example.data.repository.AmalFirestoreRepository
import com.example.data.repository.AmalPreferencesRepository
import com.example.ui.screens.AmalMainShell
import com.example.ui.screens.AuthScreen
import com.example.ui.theme.AmalTheme
import com.example.ui.viewmodel.AmalViewModel
import com.google.firebase.Firebase
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.auth
import com.google.firebase.firestore.FirebaseFirestore
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Configure App Check with launch intent before setContent, ViewModels, or Firebase operations
        configureAppCheck(this, intent)
        enableEdgeToEdge()
        setContent {
            AmalTheme {
                AmalRootApp()
            }
        }
    }
}

@Composable
fun AmalRootApp() {
    val context = androidx.compose.ui.platform.LocalContext.current
    val prefsRepo = remember(context) { AmalPreferencesRepository(context.applicationContext) }
    val selectedLanguage by prefsRepo.languageFlow.collectAsStateWithLifecycle(initialValue = AmalLanguage.EN)
    val scope = rememberCoroutineScope()

    var currentUser by remember { mutableStateOf(Firebase.auth.currentUser) }
    DisposableEffect(Unit) {
        val listener = FirebaseAuth.AuthStateListener { auth ->
            currentUser = auth.currentUser
        }
        Firebase.auth.addAuthStateListener(listener)
        onDispose { Firebase.auth.removeAuthStateListener(listener) }
    }

    val user = currentUser
    if (user == null) {
        AuthScreen(
            selectedLanguage = selectedLanguage,
            onSelectLanguage = { lang -> scope.launch { prefsRepo.setLanguage(lang) } },
            onAuthSuccess = { currentUser = Firebase.auth.currentUser }
        )
    } else {
        val uid = user.uid
        key(uid) {
            val viewModel: AmalViewModel = viewModel(
                key = uid,
                factory = viewModelFactory {
                    initializer {
                        val app = checkNotNull(this[APPLICATION_KEY]) {
                            "APPLICATION_KEY missing from CreationExtras"
                        }
                        val databaseId = app.getString(R.string.firestore_database_id)
                        val firestore = FirebaseFirestore.getInstance(databaseId)
                        val roomDb = AmalRoomDatabase.getInstance(app)
                        val firestoreRepo = AmalFirestoreRepository(firestore, roomDb.amalDao())
                        val reconciliationRepo = com.example.data.repository.ArchitectureReconciliationRepository(
                            localDao = roomDb.amalDao()
                        )
                        AmalViewModel(
                            firestoreRepo = firestoreRepo,
                            aiRepo = AmalAiRepository(),
                            prefsRepo = AmalPreferencesRepository(app),
                            currentUserId = uid,
                            userDisplayName = user.displayName ?: "AMAL Partner",
                            userEmail = user.email,
                            reconciliationRepo = reconciliationRepo
                        )
                    }
                }
            )
            AmalMainShell(
                viewModel = viewModel,
                onSignedOut = { currentUser = null }
            )
        }
    }
}
