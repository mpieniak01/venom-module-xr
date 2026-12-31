namespace Venom.QuestScanner
{
    // Camera inputs are consumed even while waiting for permission or transport.
    public static class ScannerCameraInput
    {
        public enum Action { Room, Start, Retry, Select, Stop, Stay }

        public static Action Resolve(bool inCameraView, bool armed, bool cameras,
            bool confirm, bool stop, bool alternate)
        {
            if (!inCameraView) return cameras ? Action.Start : Action.Room;
            if (stop) return Action.Stop;
            if (armed) return Action.Stay;
            if (cameras || confirm) return Action.Retry;
            if (alternate) return Action.Select;
            return Action.Stay;
        }
    }
}
