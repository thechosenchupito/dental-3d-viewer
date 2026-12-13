// Keeps the working session across the page reload made by a language change: the files of the model and the state
// of the work are stored in the IndexedDB of the browser (on this computer only) just before the reload, and read back
// once after it. The stored copy is deleted as soon as it is read, so a patient scan does not stay in the browser.

const databaseName = 'ov_session';
const storeName = 'session';
const sessionKey = 'current';
// a session older than this is not restored (e.g. the reload did not happen and the page was opened again later)
const maxSessionAge = 10 * 60 * 1000;

function OpenDatabase ()
{
    return new Promise ((resolve, reject) => {
        if (!window.indexedDB) {
            reject (new Error ('IndexedDB is not available'));
            return;
        }
        let request = window.indexedDB.open (databaseName, 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore (storeName);
        };
        request.onsuccess = () => {
            resolve (request.result);
        };
        request.onerror = () => {
            reject (request.error);
        };
    });
}

// Runs one request on the session store and resolves with its result when the transaction is complete.
function RunStoreRequest (mode, createRequest)
{
    return OpenDatabase ().then ((database) => {
        return new Promise ((resolve, reject) => {
            let transaction = database.transaction (storeName, mode);
            let request = createRequest (transaction.objectStore (storeName));
            transaction.oncomplete = () => {
                database.close ();
                resolve (request.result);
            };
            transaction.onerror = () => {
                database.close ();
                reject (transaction.error);
            };
            transaction.onabort = () => {
                database.close ();
                reject (transaction.error);
            };
        });
    });
}

// Stores the session (a plain object, file contents as ArrayBuffer) in place of the previous one.
export function SaveSession (session)
{
    session.time = Date.now ();
    return RunStoreRequest ('readwrite', (store) => store.put (session, sessionKey));
}

// Reads the stored session and deletes it; resolves with null when there is none, when it is too old or when the
// browser storage cannot be read. A content stored as Blob is read into memory before the record is deleted, because
// such a Blob may be backed by the stored record.
export function TakeSession ()
{
    let session = null;
    return RunStoreRequest ('readonly', (store) => store.get (sessionKey)).then ((stored) => {
        session = stored || null;
        if (session === null) {
            return null;
        }
        return Promise.all (session.files.map ((file) => (file.content instanceof Blob) ? file.content.arrayBuffer () : file.content));
    }).then ((contents) => {
        if (session === null) {
            return null;
        }
        session.files.forEach ((file, index) => {
            file.content = contents[index];
        });
        return RunStoreRequest ('readwrite', (store) => store.delete (sessionKey));
    }).then (() => {
        if (session === null || !(Date.now () - session.time < maxSessionAge)) {
            return null;
        }
        return session;
    }).catch (() => {
        // the scan must not stay in the browser even when it cannot be read back
        return RunStoreRequest ('readwrite', (store) => store.delete (sessionKey)).catch (() => {}).then (() => null);
    });
}
