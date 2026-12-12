import { AddDiv } from '../engine/viewer/domutils.js';

// Full window loading screen with a spinner and a text, shown while the model loads and while the dental steps (arch
// recognition, arch split, cusps and grids) run. It covers the page, so nothing can be clicked meanwhile.
// Show and Hide are counted: the screen stays while any of the running steps still needs it, showing the text of the
// last one.
export class LoadingScreen
{
    constructor ()
    {
        this.count = 0;
        this.screen = null;
        this.textDiv = null;
    }

    IsVisible ()
    {
        return this.count > 0;
    }

    Show (text)
    {
        this.count += 1;
        if (this.screen === null) {
            this.screen = AddDiv (document.body, 'ov_loading_screen');
            let box = AddDiv (this.screen, 'ov_loading_box');
            AddDiv (box, 'ov_loading_spinner');
            this.textDiv = AddDiv (box, 'ov_loading_text');
        }
        this.SetText (text);
    }

    SetText (text)
    {
        if (this.textDiv !== null) {
            this.textDiv.textContent = text;
        }
    }

    Hide ()
    {
        if (this.count === 0) {
            return;
        }
        this.count -= 1;
        if (this.count === 0) {
            this.screen.remove ();
            this.screen = null;
            this.textDiv = null;
        }
    }

    // Shows the screen, waits until the browser has drawn it, then runs the task: the dental steps block the page
    // while they run, so the screen must be on the screen before they start. The task calls done when it finished
    // (also from an asynchronous callback); a task started inside another one keeps the screen and changes its text.
    Run (text, task)
    {
        this.Show (text);
        let isDone = false;
        let done = () => {
            if (!isDone) {
                isDone = true;
                this.Hide ();
            }
        };
        // the first frame draws the screen, the timeout runs the task after that frame is presented
        requestAnimationFrame (() => {
            setTimeout (() => {
                try {
                    task (done);
                } catch (error) {
                    done ();
                    throw error;
                }
            }, 0);
        });
    }
}
